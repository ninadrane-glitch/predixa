import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type INestApplication, RequestMethod, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@aii/database";
import { AppModule } from "../src/app.module.js";

describe("Stage 13 Main Decision Dashboard (integration)", () => {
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

  it("cross-checks all 10 KPI cards & 8 sections against PostgreSQL, enforces backend filters, handles missing cost honestly, and preserves tenant isolation", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `dash-owner-a-${suffix}@example.in`;
    const ownerBEmail = `dash-owner-b-${suffix}@example.in`;
    createdUserEmails.push(ownerAEmail, ownerBEmail);

    const server = app.getHttpServer();
    const agentA = request.agent(server);
    const agentB = request.agent(server);

    const regA = await agentA
      .post("/api/v1/auth/register")
      .send({
        email: ownerAEmail,
        password: "OwnerPassword!2026",
        fullName: "Dash Owner A",
        organizationName: `Dash Brand A ${suffix}`,
      })
      .expect(201);
    const orgAId = regA.body.user.activeOrganization.organizationId as string;
    const ownerAUserId = regA.body.user.id as string;
    createdOrgIds.push(orgAId);

    const regB = await agentB
      .post("/api/v1/auth/register")
      .send({
        email: ownerBEmail,
        password: "OwnerPassword!2026",
        fullName: "Dash Owner B",
        organizationName: `Dash Brand B ${suffix}`,
      })
      .expect(201);
    const orgBId = regB.body.user.activeOrganization.organizationId as string;
    createdOrgIds.push(orgBId);

    // Master setup in Org A
    const [catSerums, catOils] = await Promise.all([
      prisma.productCategory.create({
        data: { organizationId: orgAId, code: "SERUMS", name: "Face Serums" },
      }),
      prisma.productCategory.create({
        data: { organizationId: orgAId, code: "OILS", name: "Hair Oils" },
      }),
    ]);

    const [prodSerum, prodOil] = await Promise.all([
      prisma.product.create({
        data: {
          organizationId: orgAId,
          categoryId: catSerums.id,
          productCode: "PRD-SERUM",
          name: "Vitamin C Serum",
        },
      }),
      prisma.product.create({
        data: {
          organizationId: orgAId,
          categoryId: catOils.id,
          productCode: "PRD-OIL",
          name: "Herbal Hair Oil",
        },
      }),
    ]);

    const [skuSerum, skuOil] = await Promise.all([
      prisma.sKU.create({
        data: {
          organizationId: orgAId,
          productId: prodSerum.id,
          skuCode: "SERUM-10",
          name: "Serum 30ml",
          unitCost: 200,
        },
      }),
      prisma.sKU.create({
        data: {
          organizationId: orgAId,
          productId: prodOil.id,
          skuCode: "OIL-20",
          name: "Oil 200ml",
          unitCost: 100,
        },
      }),
    ]);

    const [whMum, whBlr, sup] = await Promise.all([
      prisma.warehouse.create({
        data: { organizationId: orgAId, code: "MUM-01", name: "Mumbai FC" },
      }),
      prisma.warehouse.create({
        data: { organizationId: orgAId, code: "BLR-01", name: "Bengaluru FC" },
      }),
      prisma.supplier.create({
        data: {
          organizationId: orgAId,
          code: "SUP-DASH",
          name: "Dash Supplier",
          defaultLeadTimeDays: 10,
        },
      }),
    ]);

    const now = new Date("2026-12-18T10:00:00.000Z");
    const earlierDate = new Date("2026-12-05T10:00:00.000Z");

    const snapCurrent = await prisma.inventorySnapshot.create({
      data: { organizationId: orgAId, warehouseId: whMum.id, snapshotAt: now },
    });

    // Reconciled positions:
    // - (skuSerum, whMum): onHand 60, reserved 10, available 50, unitCost 200 -> value 12,000
    // - (skuOil, whBlr): onHand 300, reserved 0, available 300, unitCost 100 -> value 30,000
    // Total inventory units = 360, available = 350, total value = 42,000
    await prisma.reconciledInventoryPosition.createMany({
      data: [
        {
          organizationId: orgAId,
          skuId: skuSerum.id,
          warehouseId: whMum.id,
          onHandQty: 60,
          reservedQty: 10,
          availableQty: 50,
          status: "RECONCILED",
          authoritativeSnapshotId: snapCurrent.id,
          ruleExplanation: "Primary ERP",
          provenanceJson: {},
          reconciledAt: now,
        },
        {
          organizationId: orgAId,
          skuId: skuOil.id,
          warehouseId: whBlr.id,
          onHandQty: 300,
          reservedQty: 0,
          availableQty: 300,
          status: "RECONCILED",
          authoritativeSnapshotId: snapCurrent.id,
          ruleExplanation: "Primary ERP",
          provenanceJson: {},
          reconciledAt: now,
        },
      ],
    });

    // Sales daily distinguishing channels
    await prisma.salesDaily.createMany({
      data: [
        {
          organizationId: orgAId,
          skuId: skuSerum.id,
          warehouseId: whMum.id,
          channel: "AMAZON",
          salesDate: new Date("2026-12-17T00:00:00.000Z"),
          unitsSold: 10,
          logicalRowKey: `amz-${suffix}`,
        },
        {
          organizationId: orgAId,
          skuId: skuOil.id,
          warehouseId: whBlr.id,
          channel: "SHOPIFY",
          salesDate: new Date("2026-12-16T00:00:00.000Z"),
          unitsSold: 2,
          logicalRowKey: `shop-${suffix}`,
        },
      ],
    });

    // Stockout risk snapshots:
    // - (skuSerum, whMum): avail 50, demand 10/d -> 5d cover (CRITICAL)
    // - (skuOil, whBlr): avail 300, demand 2/d -> 150d cover (HEALTHY)
    // Demand-weighted avg cover = (50 + 300) / (10 + 2) = 350 / 12 = 29.17 days
    await prisma.stockoutRiskSnapshot.createMany({
      data: [
        {
          organizationId: orgAId,
          skuId: skuSerum.id,
          warehouseId: whMum.id,
          riskLabel: "CRITICAL",
          availableQty: 50,
          eligibleInboundQty: 0,
          forecastMethod: "MA_30",
          forecastDailyDemand: 10,
          simpleStockCoverDays: 5,
          daysUntilStockout: 5,
          timePhasedStockoutDate: new Date("2026-12-23T00:00:00.000Z"),
          firstShortageBeforeInbound: true,
          supplierLeadTimeDays: 10,
          planningHorizonDays: 30,
          projectedCurveJson: [],
          thresholdExplanation: "5d cover < 10d lead time",
          warningsJson: [],
          calculatedAt: now,
        },
        {
          organizationId: orgAId,
          skuId: skuOil.id,
          warehouseId: whBlr.id,
          riskLabel: "HEALTHY",
          availableQty: 300,
          eligibleInboundQty: 0,
          forecastMethod: "MA_30",
          forecastDailyDemand: 2,
          simpleStockCoverDays: 150,
          planningHorizonDays: 30,
          projectedCurveJson: [],
          thresholdExplanation: "150d cover healthy",
          warningsJson: [],
          calculatedAt: now,
        },
      ],
    });

    // Excess inventory snapshot for Oil in BLR (180 units * 100 = 18,000)
    await prisma.excessInventorySnapshot.create({
      data: {
        organizationId: orgAId,
        skuId: skuOil.id,
        warehouseId: whBlr.id,
        classification: "EXCESS",
        isExcess: true,
        availableQty: 300,
        onHandQty: 300,
        targetStockQty: 120,
        excessUnits: 180,
        unitCost: 100,
        costBasis: "LATEST_SKU_COST",
        excessValueAmount: 18_000,
        suggestedActionsJson: [],
        warningsJson: [],
        traceJson: {},
        calculatedAt: now,
      },
    });

    // Open Overdue PO (1 PO, 120 open units) & Pending Transfer (1 Transfer, 25 units)
    const dashPo = await prisma.purchaseOrder.create({
      data: {
        organizationId: orgAId,
        poNumber: `PO-DASH-${suffix}`,
        supplierId: sup.id,
        destinationWarehouseId: whMum.id,
        status: "CONFIRMED",
        orderDate: now,
        expectedDeliveryDate: earlierDate,
      },
    });
    await prisma.purchaseOrderItem.create({
      data: {
        organizationId: orgAId,
        purchaseOrderId: dashPo.id,
        skuId: skuSerum.id,
        orderedQty: 150,
        receivedQty: 30,
      },
    });
    const dashTransfer = await prisma.stockTransfer.create({
      data: {
        organizationId: orgAId,
        transferNumber: `TR-DASH-${suffix}`,
        sourceWarehouseId: whBlr.id,
        destinationWarehouseId: whMum.id,
        status: "APPROVED",
        requestedAt: now,
      },
    });
    await prisma.stockTransferItem.create({
      data: {
        organizationId: orgAId,
        stockTransferId: dashTransfer.id,
        skuId: skuOil.id,
        requestedQty: 25,
      },
    });

    // Recommendations (1 NEW PURCHASE_ORDER, 1 COMPLETED STOCKOUT_RISK)
    const dashRec = await prisma.recommendation.create({
      data: {
        organizationId: orgAId,
        type: "PURCHASE_ORDER",
        issueKey: `PURCHASE:${skuSerum.id}:${whMum.id}`,
        priorityScore: 88,
        priorityBand: "CRITICAL",
        priorityReason: "Critical stockout risk",
        confidenceStatus: "AVAILABLE",
        lifecycleStatus: "NEW",
        workflowStatus: "PROPOSED",
        skuId: skuSerum.id,
        warehouseId: whMum.id,
        supplierId: sup.id,
        recommendedQty: 200,
        financialImpactAmount: 40_000,
        summary: "Order 200 units of SERUM-10 for MUM-01",
        isLatest: true,
        calculatedAt: now,
      },
    });
    await prisma.recommendationAction.create({
      data: {
        organizationId: orgAId,
        recommendationId: dashRec.id,
        actorUserId: ownerAUserId,
        status: "PROPOSED",
        note: "Initial recommendation",
        actedAt: now,
      },
    });
    await prisma.recommendation.create({
      data: {
        organizationId: orgAId,
        type: "STOCKOUT_RISK",
        issueKey: `STOCKOUT:${skuOil.id}:${whBlr.id}`,
        priorityScore: 45,
        priorityBand: "MEDIUM",
        priorityReason: "Completed past action",
        confidenceStatus: "AVAILABLE",
        lifecycleStatus: "COMPLETED",
        workflowStatus: "APPROVED",
        skuId: skuOil.id,
        warehouseId: whBlr.id,
        recommendedQty: 50,
        summary: "Completed review for OIL-20",
        isLatest: true,
        calculatedAt: now,
      },
    });

    // Full unfiltered Dashboard cross-check
    const dashAll = await agentA.get("/api/v1/dashboard").expect(200);
    expect(dashAll.body.kpis.totalInventoryUnits).toBe(360);
    expect(dashAll.body.kpis.availableInventoryUnits).toBe(350);
    expect(dashAll.body.kpis.totalInventoryValue).toBe(42_000);
    expect(dashAll.body.kpis.criticalStockoutSkusCount).toBe(1);
    expect(dashAll.body.kpis.atRiskSkusCount).toBe(1);
    expect(dashAll.body.kpis.excessInventoryValue).toBe(18_000);
    expect(dashAll.body.kpis.averageStockCoverDays).toBeCloseTo(29.17, 1);
    expect(dashAll.body.kpis.openPurchaseOrdersCount).toBe(1);
    expect(dashAll.body.kpis.openPurchaseOrderUnits).toBe(120);
    expect(dashAll.body.kpis.pendingTransfersCount).toBe(1);
    expect(dashAll.body.kpis.pendingTransferUnits).toBe(25);
    expect(dashAll.body.kpis.pendingRecommendationsCount).toBe(1);
    expect(dashAll.body.warehouseComparison.length).toBe(2);
    expect(dashAll.body.criticalStockoutDecisions.total).toBe(1);
    expect(dashAll.body.purchaseRecommendations.total).toBe(1);
    expect(dashAll.body.supplierAndInboundWarnings.length).toBeGreaterThanOrEqual(
      1,
    );
    expect(dashAll.body.recentRecommendationActions.length).toBe(1);

    // Filter verification: warehouseId=whMum alters units & values
    const dashMum = await agentA
      .get(`/api/v1/dashboard?warehouseId=${whMum.id}`)
      .expect(200);
    expect(dashMum.body.kpis.totalInventoryUnits).toBe(60);
    expect(dashMum.body.kpis.availableInventoryUnits).toBe(50);
    expect(dashMum.body.kpis.totalInventoryValue).toBe(12_000);

    // Filter verification: categoryId=catOils isolates Oil (300 units, 0 critical)
    const dashOils = await agentA
      .get(`/api/v1/dashboard?categoryId=${catOils.id}`)
      .expect(200);
    expect(dashOils.body.kpis.totalInventoryUnits).toBe(300);
    expect(dashOils.body.kpis.criticalStockoutSkusCount).toBe(0);

    // Filter verification: channel=AMAZON narrows to Serum
    const dashAmz = await agentA
      .get("/api/v1/dashboard?channel=AMAZON")
      .expect(200);
    expect(dashAmz.body.kpis.totalInventoryUnits).toBe(60);
    expect(dashAmz.body.kpis.totalInventoryValue).toBe(12_000);

    // Filter verification: skuId=skuSerum
    const dashSku = await agentA
      .get(`/api/v1/dashboard?skuId=${skuSerum.id}`)
      .expect(200);
    expect(dashSku.body.kpis.totalInventoryUnits).toBe(60);

    // Filter verification: recommendationStatus=COMPLETED finds completed item
    const dashCompleted = await agentA
      .get("/api/v1/dashboard?recommendationStatus=COMPLETED")
      .expect(200);
    expect(dashCompleted.body.kpis.pendingRecommendationsCount).toBe(1);
    expect(dashCompleted.body.purchaseRecommendations.total).toBe(0);

    // Filter verification: future date range yields empty bounded totals
    const dashFuture = await agentA
      .get("/api/v1/dashboard?startDate=2027-01-01&endDate=2027-01-31")
      .expect(200);
    expect(dashFuture.body.kpis.totalInventoryUnits).toBe(0);
    expect(dashFuture.body.kpis.totalInventoryValue).toBeNull();

    // Channels list verification
    const channelsRes = await agentA
      .get("/api/v1/dashboard/channels")
      .expect(200);
    expect(channelsRes.body.channels).toEqual(["AMAZON", "SHOPIFY"]);

    // Tenant isolation: Org B sees zero Org A data
    const dashB = await agentB.get("/api/v1/dashboard").expect(200);
    expect(dashB.body.kpis.totalInventoryUnits).toBe(0);
    expect(dashB.body.kpis.totalInventoryValue).toBeNull();
    expect(dashB.body.kpis.pendingRecommendationsCount).toBe(0);
  });

  it("returns null monetary KPIs cleanly when costs cover fewer than 50% of inventory or excess positions", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerEmail = `dash-nocost-${suffix}@example.in`;
    createdUserEmails.push(ownerEmail);

    const server = app.getHttpServer();
    const agent = request.agent(server);
    const reg = await agent
      .post("/api/v1/auth/register")
      .send({
        email: ownerEmail,
        password: "OwnerPassword!2026",
        fullName: "NoCost Owner",
        organizationName: `NoCost Brand ${suffix}`,
      })
      .expect(201);
    const orgId = reg.body.user.activeOrganization.organizationId as string;
    createdOrgIds.push(orgId);

    const wh = await prisma.warehouse.create({
      data: { organizationId: orgId, code: "DEL-01", name: "Delhi FC" },
    });
    const [skuCostless1, skuCostless2, skuWithCost] = await Promise.all([
      prisma.sKU.create({
        data: { organizationId: orgId, skuCode: "NC-1", name: "Costless 1" },
      }),
      prisma.sKU.create({
        data: { organizationId: orgId, skuCode: "NC-2", name: "Costless 2" },
      }),
      prisma.sKU.create({
        data: {
          organizationId: orgId,
          skuCode: "C-3",
          name: "Costed 3",
          unitCost: 100,
        },
      }),
    ]);

    const now = new Date("2026-12-18T10:00:00.000Z");
    await prisma.reconciledInventoryPosition.createMany({
      data: [
        {
          organizationId: orgId,
          skuId: skuCostless1.id,
          warehouseId: wh.id,
          onHandQty: 100,
          availableQty: 100,
          status: "RECONCILED",
          ruleExplanation: "Test",
          provenanceJson: {},
          reconciledAt: now,
        },
        {
          organizationId: orgId,
          skuId: skuCostless2.id,
          warehouseId: wh.id,
          onHandQty: 100,
          availableQty: 100,
          status: "RECONCILED",
          ruleExplanation: "Test",
          provenanceJson: {},
          reconciledAt: now,
        },
        {
          organizationId: orgId,
          skuId: skuWithCost.id,
          warehouseId: wh.id,
          onHandQty: 100,
          availableQty: 100,
          status: "RECONCILED",
          ruleExplanation: "Test",
          provenanceJson: {},
          reconciledAt: now,
        },
      ],
    });

    await prisma.excessInventorySnapshot.create({
      data: {
        organizationId: orgId,
        skuId: skuCostless1.id,
        warehouseId: wh.id,
        classification: "EXCESS",
        isExcess: true,
        availableQty: 100,
        onHandQty: 100,
        targetStockQty: 20,
        excessUnits: 80,
        unitCost: null,
        excessValueAmount: null,
        suggestedActionsJson: [],
        warningsJson: [],
        traceJson: {},
        calculatedAt: now,
      },
    });

    const dash = await agent.get("/api/v1/dashboard").expect(200);
    // 1 of 3 positions has cost (33% < 50%) -> must return null instead of misleading partial sum
    expect(dash.body.kpis.totalInventoryUnits).toBe(300);
    expect(dash.body.kpis.totalInventoryValue).toBeNull();
    expect(dash.body.kpis.missingCostInventoryPositionsCount).toBe(2);
    expect(dash.body.kpis.excessInventoryValue).toBeNull();
    expect(dash.body.kpis.missingCostExcessCount).toBe(1);
    expect(
      dash.body.dataFreshnessAndQuality.missingUnitCostSkusCount,
    ).toBe(2);
  });
});
