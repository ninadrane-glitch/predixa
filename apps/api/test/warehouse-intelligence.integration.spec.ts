import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type INestApplication, RequestMethod, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@aii/database";
import { AppModule } from "../src/app.module.js";

describe("Stage 9 Warehouse Intelligence, Feasibility & Advisory Transfer Lifecycle (integration)", () => {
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

  it("evaluates surplus & late transfers safely, enforces safety stock on edits, executes full transfer lifecycle, RBAC, and tenant isolation", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `wi-owner-a-${suffix}@example.in`;
    const ownerBEmail = `wi-owner-b-${suffix}@example.in`;
    const viewerAEmail = `wi-viewer-a-${suffix}@example.in`;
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
        fullName: "Warehouse Owner A",
        organizationName: `WH Brand A ${suffix}`,
      })
      .expect(201);
    const orgAId = regA.body.user.activeOrganization.organizationId as string;
    const userAId = regA.body.user.id as string;
    const csrfA = regA.body.csrfToken as string;
    createdOrgIds.push(orgAId);

    const regB = await agentB
      .post("/api/v1/auth/register")
      .send({
        email: ownerBEmail,
        password: "OwnerPassword!2026",
        fullName: "Warehouse Owner B",
        organizationName: `WH Brand B ${suffix}`,
      })
      .expect(201);
    const csrfB = regB.body.csrfToken as string;
    createdOrgIds.push(regB.body.user.activeOrganization.organizationId as string);

    const anchor = new Date("2026-12-17T12:00:00.000Z");

    const [whMum, whBlr, whDel, supplier, cat] = await Promise.all([
      prisma.warehouse.create({
        data: {
          organizationId: orgAId,
          code: "MUM-01",
          name: "Mumbai Donor Hub",
          city: "Mumbai",
          state: "MH",
        },
      }),
      prisma.warehouse.create({
        data: {
          organizationId: orgAId,
          code: "BLR-01",
          name: "Bengaluru Urgent FC",
          city: "Bengaluru",
          state: "KA",
        },
      }),
      prisma.warehouse.create({
        data: {
          organizationId: orgAId,
          code: "DEL-01",
          name: "Delhi Remote FC",
          city: "Delhi",
          state: "DL",
        },
      }),
      prisma.supplier.create({
        data: {
          organizationId: orgAId,
          code: "SUP-01",
          name: "Bharat Formulations",
          defaultLeadTimeDays: 10,
        },
      }),
      prisma.productCategory.create({
        data: {
          organizationId: orgAId,
          code: "CREAMS",
          name: "Creams",
        },
      }),
    ]);

    const prod = await prisma.product.create({
      data: {
        organizationId: orgAId,
        productCode: "PROD-CREAM",
        name: "Barrier Cream",
        categoryId: cat.id,
      },
    });

    const skuMain = await prisma.sKU.create({
      data: {
        organizationId: orgAId,
        productId: prod.id,
        skuCode: "CREAM-50G",
        name: "Barrier Cream 50g",
        unitCost: 150,
        safetyStockDays: 6,
      },
    });
    const skuNoCost = await prisma.sKU.create({
      data: {
        organizationId: orgAId,
        productId: prod.id,
        skuCode: "CREAM-NOCOST",
        name: "Sample Sachet",
        unitCost: null,
        safetyStockDays: 5,
      },
    });

    await prisma.supplierSKU.create({
      data: {
        organizationId: orgAId,
        supplierId: supplier.id,
        skuId: skuMain.id,
        supplierSkuRef: "SUP-CREAM-50G",
        unitCost: 150,
        leadTimeDays: 10,
        moqUnits: 50,
        isPrimary: true,
      },
    });

    // CalculationRun & InventoryCalculationResult + StockoutRiskSnapshot
    const calcRun = await prisma.calculationRun.create({
      data: {
        organizationId: orgAId,
        triggeredByUserId: userAId,
        formulaVersion: "2026.12.1",
        asOfDate: anchor,
        totalPositionsEvaluated: 4,
        computedCount: 4,
      },
    });

    // MUM-01: avail=200, safetyStock=60 -> surplus=140
    // DEL-01: avail=100, safetyStock=80 -> surplus=20 (but DEL->BLR transit=8d arrives AFTER Dec 20 stockout)
    // BLR-01: avail=20, eligibleInbound=10, targetStock=190 -> shortage=160, CRITICAL stockout 2026-12-20 (3d)
    await prisma.inventoryCalculationResult.createMany({
      data: [
        {
          organizationId: orgAId,
          calculationRunId: calcRun.id,
          skuId: skuMain.id,
          warehouseId: whMum.id,
          onHandQty: 220,
          reservedQty: 15,
          damagedQty: 5,
          blockedQty: 0,
          availableQty: 200,
          inTransitQty: 0,
          eligibleInboundQty: 0,
          forecastDailyDemand: 10,
          safetyStockQty: 60,
          stockCoverDays: 20,
          targetStockQty: 180,
          netPurchaseRequirementQty: 0,
          excessUnits: 20,
          unitCost: 150,
          effectiveLeadTimeDays: 10,
          status: "COMPUTED",
          traceJson: {},
          calculatedAt: anchor,
        },
        {
          organizationId: orgAId,
          calculationRunId: calcRun.id,
          skuId: skuMain.id,
          warehouseId: whBlr.id,
          onHandQty: 25,
          reservedQty: 5,
          damagedQty: 0,
          blockedQty: 0,
          availableQty: 20,
          inTransitQty: 10,
          eligibleInboundQty: 10,
          forecastDailyDemand: 10,
          safetyStockQty: 60,
          stockCoverDays: 2,
          targetStockQty: 190,
          netPurchaseRequirementQty: 160,
          excessUnits: 0,
          unitCost: 150,
          effectiveLeadTimeDays: 10,
          status: "COMPUTED",
          traceJson: {},
          calculatedAt: anchor,
        },
        {
          organizationId: orgAId,
          calculationRunId: calcRun.id,
          skuId: skuMain.id,
          warehouseId: whDel.id,
          onHandQty: 100,
          reservedQty: 0,
          damagedQty: 0,
          blockedQty: 0,
          availableQty: 100,
          inTransitQty: 0,
          eligibleInboundQty: 0,
          forecastDailyDemand: 10,
          safetyStockQty: 80,
          stockCoverDays: 10,
          targetStockQty: 100,
          netPurchaseRequirementQty: 0,
          excessUnits: 0,
          unitCost: 150,
          effectiveLeadTimeDays: 10,
          status: "COMPUTED",
          traceJson: {},
          calculatedAt: anchor,
        },
        {
          organizationId: orgAId,
          calculationRunId: calcRun.id,
          skuId: skuNoCost.id,
          warehouseId: whMum.id,
          onHandQty: 50,
          reservedQty: 0,
          damagedQty: 0,
          blockedQty: 0,
          availableQty: 50,
          inTransitQty: 0,
          eligibleInboundQty: 0,
          forecastDailyDemand: 2,
          safetyStockQty: 10,
          stockCoverDays: 25,
          targetStockQty: 40,
          netPurchaseRequirementQty: 0,
          excessUnits: 10,
          unitCost: null,
          status: "COMPUTED",
          traceJson: {},
          calculatedAt: anchor,
        },
      ],
    });

    await prisma.stockoutRiskSnapshot.create({
      data: {
        organizationId: orgAId,
        skuId: skuMain.id,
        warehouseId: whBlr.id,
        riskLabel: "CRITICAL",
        availableQty: 20,
        eligibleInboundQty: 10,
        forecastMethod: "MA_30",
        forecastDailyDemand: 10,
        simpleStockCoverDays: 2,
        timePhasedStockoutDate: new Date("2026-12-20T00:00:00.000Z"),
        daysUntilStockout: 3,
        firstShortageBeforeInbound: true,
        supplierLeadTimeDays: 10,
        reorderPointQty: 160,
        highRiskThresholdQty: 192,
        planningHorizonDays: 30,
        projectedCurveJson: [],
        thresholdExplanation: "CRITICAL shortage in 3d",
        warningsJson: [],
        calculatedAt: anchor,
      },
    });

    // Configure Lanes: MUM->BLR is 2d (timely, costs known, packSize 10); DEL->BLR is 8d (LATE)
    await agentA
      .put("/api/v1/warehouse-intelligence/lanes")
      .set("x-csrf-token", csrfA)
      .send({
        sourceWarehouseId: whMum.id,
        destinationWarehouseId: whBlr.id,
        transitDays: 2,
        transferCostPerUnit: 12,
        fixedTransferCost: 300,
        packSize: 10,
      })
      .expect(200);

    await agentA
      .put("/api/v1/warehouse-intelligence/lanes")
      .set("x-csrf-token", csrfA)
      .send({
        sourceWarehouseId: whDel.id,
        destinationWarehouseId: whBlr.id,
        transitDays: 8,
      })
      .expect(200);

    // Run transfer analysis
    const runRes = await agentA
      .post("/api/v1/warehouse-intelligence/run")
      .set("x-csrf-token", csrfA)
      .send({ asOfDate: anchor.toISOString() })
      .expect(201);

    expect(runRes.body.generatedCount).toBe(2);
    expect(runRes.body.feasibleCount).toBe(1);
    expect(runRes.body.lateCount).toBe(1);

    // Dashboard verification (real inventory value + missingCostSkuCount preserved)
    const dashRes = await agentA
      .get("/api/v1/warehouse-intelligence/dashboard")
      .expect(200);
    const mumDash = (dashRes.body.warehouses as Array<Record<string, unknown>>).find(
      (w) => w.warehouseCode === "MUM-01",
    )!;
    expect(mumDash.availableUnits).toBe(250); // 200 + 50
    expect(mumDash.inventoryValueAmount).toBe(30000); // 200 * 150 (missing cost SKU NOT treated as 0 cost)
    expect(mumDash.missingCostSkuCount).toBe(1);
    expect(mumDash.excessSkuCount).toBe(2);

    // Comparison matrix verification (distinct buckets preserved)
    const compRes = await agentA
      .get("/api/v1/warehouse-intelligence/comparison?onlyShortages=true")
      .expect(200);
    expect(compRes.body.items[0].warehouseCode).toBe("BLR-01");
    expect(compRes.body.items[0].onHandQty).toBe(25);
    expect(compRes.body.items[0].reservedQty).toBe(5);
    expect(compRes.body.items[0].availableQty).toBe(20);
    expect(compRes.body.items[0].projectedShortageQty).toBe(160);

    // Inspect recommendations: MUM->BLR feasible & <= safety cap; DEL->BLR marked LATE_FOR_SHORTAGE
    const recList = await agentA
      .get("/api/v1/warehouse-intelligence/recommendations")
      .expect(200);
    const recs = recList.body.items as Array<Record<string, unknown>>;
    const timelyRec = recs.find((r) => r.sourceWarehouseCode === "MUM-01")!;
    const lateRec = recs.find((r) => r.sourceWarehouseCode === "DEL-01")!;

    expect(timelyRec.recommendedQty).toBe(140);
    expect(timelyRec.sourceAvailableAfter).toBe(60); // >= safety stock 60
    expect(timelyRec.feasibilityStatus).toBe("FEASIBLE_TIMELY");
    expect(timelyRec.isFeasibleForImmediateShortage).toBe(true);

    expect(lateRec.feasibilityStatus).toBe("LATE_FOR_SHORTAGE");
    expect(lateRec.isFeasibleForImmediateShortage).toBe(false);

    const recId = timelyRec.id as string;

    // Attempting to edit quantity above safe surplus (145 > 140) MUST FAIL with 400 (safety-stock guard)
    await agentA
      .patch(`/api/v1/warehouse-intelligence/recommendations/${recId}/edit`)
      .set("x-csrf-token", csrfA)
      .send({ editedQty: 145 })
      .expect(400);

    // Safe edit to 120 succeeds and recalculates sourceAvailableAfter=80 and transfer cost=300+120*12=1740
    const edited = await agentA
      .patch(`/api/v1/warehouse-intelligence/recommendations/${recId}/edit`)
      .set("x-csrf-token", csrfA)
      .send({ editedQty: 120, note: "Keep extra 20u buffer at MUM" })
      .expect(200);
    expect(edited.body.effectiveQty).toBe(120);
    expect(edited.body.sourceAvailableAfter).toBe(80);
    expect(edited.body.estimatedTransferCost).toBe(1740);

    // Review -> Assign -> Approve -> Reject test on lateRec -> Create Draft on timelyRec
    await agentA
      .post(`/api/v1/warehouse-intelligence/recommendations/${recId}/review`)
      .set("x-csrf-token", csrfA)
      .send({ note: "Verified physical bay availability" })
      .expect(201);

    await agentA
      .post(`/api/v1/warehouse-intelligence/recommendations/${recId}/assign`)
      .set("x-csrf-token", csrfA)
      .send({ assigneeUserId: userAId })
      .expect(201);

    await agentA
      .post(`/api/v1/warehouse-intelligence/recommendations/${recId}/approve`)
      .set("x-csrf-token", csrfA)
      .send({ note: "Approved for MUM->BLR shuttle" })
      .expect(201);

    await agentA
      .post(
        `/api/v1/warehouse-intelligence/recommendations/${String(lateRec.id)}/reject`,
      )
      .set("x-csrf-token", csrfA)
      .send({ note: "Too slow for Dec 20 stockout; ordering from supplier" })
      .expect(201);

    const draftRes = await agentA
      .post(
        `/api/v1/warehouse-intelligence/recommendations/${recId}/create-draft`,
      )
      .set("x-csrf-token", csrfA)
      .send({ notes: "Advisory draft TRF" })
      .expect(201);

    expect(draftRes.body.status).toBe("DRAFT");
    expect(draftRes.body.isAdvisoryOnly).toBe(true);
    expect(draftRes.body.items[0].requestedQty).toBe(120);
    const trId = draftRes.body.id as string;

    // Lifecycle: Mark Dispatched -> Record Receipt with Damage (triggers DISCREPANCY) -> Log Discrepancy Alert
    const dispRes = await agentA
      .post(`/api/v1/warehouse-intelligence/transfers/${trId}/dispatch`)
      .set("x-csrf-token", csrfA)
      .send({ shippedQty: 120 })
      .expect(201);
    expect(dispRes.body.status).toBe("IN_TRANSIT");
    expect(dispRes.body.items[0].shippedQty).toBe(120);

    const recptRes = await agentA
      .post(`/api/v1/warehouse-intelligence/transfers/${trId}/receipt`)
      .set("x-csrf-token", csrfA)
      .send({
        receivedQty: 110,
        damagedQty: 5,
        discrepancyReason: "5 units wet in transit; 5 missing",
      })
      .expect(201);
    expect(recptRes.body.status).toBe("DISCREPANCY");
    expect(recptRes.body.items[0].receivedQty).toBe(110);
    expect(recptRes.body.items[0].damagedQty).toBe(5);
    expect(recptRes.body.items[0].discrepancyQty).toBe(10);

    await agentA
      .post(`/api/v1/warehouse-intelligence/transfers/${trId}/discrepancy`)
      .set("x-csrf-token", csrfA)
      .send({
        discrepancyQty: 10,
        damagedQty: 5,
        discrepancyReason: "Carrier claim raised for short receipt",
      })
      .expect(201);

    // Cross-tenant isolation: Org B sees zero data and gets 404 targeting Org A IDs
    const orgBDash = await agentB
      .get("/api/v1/warehouse-intelligence/dashboard")
      .expect(200);
    expect(orgBDash.body.warehouses).toHaveLength(0);

    await agentB
      .get(`/api/v1/warehouse-intelligence/recommendations/${recId}`)
      .expect(404);
    await agentB
      .post(`/api/v1/warehouse-intelligence/transfers/${trId}/dispatch`)
      .set("x-csrf-token", csrfB)
      .send({ shippedQty: 10 })
      .expect(404);

    // RBAC: VIEWER in Org A blocked from mutating endpoints (403)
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
        organizationName: `Viewer WH Temp ${suffix}`,
      })
      .expect(201);
    createdOrgIds.push(vReg.body.user.activeOrganization.organizationId as string);
    await viewerAgent
      .post("/api/v1/organizations/invitations/accept")
      .set("x-csrf-token", vReg.body.csrfToken)
      .send({ token: inv.body.devPreviewToken })
      .expect(200);

    await viewerAgent
      .post("/api/v1/warehouse-intelligence/run")
      .set("x-csrf-token", vReg.body.csrfToken)
      .send({})
      .expect(403);
    await viewerAgent
      .get("/api/v1/warehouse-intelligence/dashboard")
      .expect(200);
  });
});
