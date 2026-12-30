import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type INestApplication, RequestMethod, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@aii/database";
import { AppModule } from "../src/app.module.js";

function isoDayOffset(anchor: Date, offsetDays: number): Date {
  const d = new Date(anchor);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

describe("Stage 11 Excess & Slow-Moving Inventory Intelligence (integration)", () => {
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

  it("identifies verified excess, non-moving vs missing sales history, missing cost caveats, ageing, advisory actions, RBAC, and tenant isolation", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `ex-owner-a-${suffix}@example.in`;
    const ownerBEmail = `ex-owner-b-${suffix}@example.in`;
    const viewerAEmail = `ex-viewer-a-${suffix}@example.in`;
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
        fullName: "Excess Owner A",
        organizationName: `Excess Brand A ${suffix}`,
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
        fullName: "Excess Owner B",
        organizationName: `Excess Brand B ${suffix}`,
      })
      .expect(201);
    const csrfB = regB.body.csrfToken as string;
    createdOrgIds.push(regB.body.user.activeOrganization.organizationId as string);

    await prisma.organization.update({
      where: { id: orgAId },
      data: {
        minHistoryDaysForForecast: 14,
        excessCoverDaysThreshold: 90,
        slowMovingWindowDays: 60,
      },
    });

    const anchor = new Date("2026-12-17T12:00:00.000Z");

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
          code: "SUP-EX",
          name: "Excess Test Supplier",
          defaultLeadTimeDays: 10,
        },
      }),
    ]);

    const skuExcess = await prisma.sKU.create({
      data: {
        organizationId: orgAId,
        skuCode: "SKU-EX-01",
        name: "Costed Excess Lotion",
        unitCost: 150,
        costBasis: "LANDED",
        sellingPrice: 450,
      },
    });
    const skuNonMoving = await prisma.sKU.create({
      data: {
        organizationId: orgAId,
        skuCode: "SKU-NM-02",
        name: "Verified Zero Demand Balm",
        unitCost: 80,
        costBasis: "WEIGHTED_AVG",
      },
    });
    const skuMissingHist = await prisma.sKU.create({
      data: {
        organizationId: orgAId,
        skuCode: "SKU-MH-03",
        name: "Unverified History Balm",
        unitCost: 100,
      },
    });
    const skuNoCost = await prisma.sKU.create({
      data: {
        organizationId: orgAId,
        skuCode: "SKU-NC-04",
        name: "Uncosted Overstock",
        unitCost: null,
      },
    });

    const run = await prisma.calculationRun.create({
      data: {
        organizationId: orgAId,
        triggeredByUserId: userAId,
        formulaVersion: "2026.12.1",
        asOfDate: anchor,
        totalPositionsEvaluated: 5,
        computedCount: 4,
      },
    });

    await prisma.inventoryCalculationResult.createMany({
      data: [
        // SKU-EX-01 @ MUM-01: avail=500, onHand=540, target=200 -> excess=300 * 150 = 45,000 INR
        {
          organizationId: orgAId,
          calculationRunId: run.id,
          skuId: skuExcess.id,
          warehouseId: whMum.id,
          onHandQty: 540,
          reservedQty: 40,
          damagedQty: 0,
          blockedQty: 0,
          availableQty: 500,
          inTransitQty: 0,
          forecastDailyDemand: 4,
          stockCoverDays: 125,
          targetStockQty: 200,
          netPurchaseRequirementQty: 0,
          excessUnits: 300,
          unitCost: 150,
          costBasis: "LANDED",
          status: "COMPUTED",
          traceJson: {},
          calculatedAt: anchor,
        },
        // SKU-EX-01 @ BLR-01: deficit! Triggers CONSIDER_WAREHOUSE_TRANSFER on MUM-01
        {
          organizationId: orgAId,
          calculationRunId: run.id,
          skuId: skuExcess.id,
          warehouseId: whBlr.id,
          onHandQty: 5,
          availableQty: 5,
          forecastDailyDemand: 5,
          stockCoverDays: 1,
          targetStockQty: 100,
          netPurchaseRequirementQty: 95,
          excessUnits: 0,
          unitCost: 150,
          status: "COMPUTED",
          traceJson: {},
          calculatedAt: anchor,
        },
        // SKU-NM-02 @ MUM-01: avail=120, forecast=0, verified 0 sales -> NON_MOVING (excess=120 * 80 = 9,600)
        {
          organizationId: orgAId,
          calculationRunId: run.id,
          skuId: skuNonMoving.id,
          warehouseId: whMum.id,
          onHandQty: 120,
          availableQty: 120,
          forecastDailyDemand: 0,
          targetStockQty: 0,
          excessUnits: 120,
          unitCost: 80,
          status: "ZERO_DEMAND",
          traceJson: {},
          calculatedAt: anchor,
        },
        // SKU-MH-03 @ MUM-01: avail=80, only 2 sales days -> MISSING_SALES_HISTORY
        {
          organizationId: orgAId,
          calculationRunId: run.id,
          skuId: skuMissingHist.id,
          warehouseId: whMum.id,
          onHandQty: 80,
          availableQty: 80,
          unitCost: 100,
          status: "UNAVAILABLE",
          traceJson: {},
          calculatedAt: anchor,
        },
        // SKU-NC-04 @ MUM-01: avail=300, demand=2, target=50 -> excess=250, NO COST -> excessValueAmount=null
        {
          organizationId: orgAId,
          calculationRunId: run.id,
          skuId: skuNoCost.id,
          warehouseId: whMum.id,
          onHandQty: 300,
          availableQty: 300,
          forecastDailyDemand: 2,
          stockCoverDays: 150,
          targetStockQty: 50,
          excessUnits: 250,
          unitCost: null,
          status: "COMPUTED",
          traceJson: {},
          calculatedAt: anchor,
        },
      ],
    });

    // Open unconfirmed PO on SKU-EX-01 @ MUM-01 -> triggers STOP_OR_REDUCE_PURCHASING
    const redPo = await prisma.purchaseOrder.create({
      data: {
        organizationId: orgAId,
        poNumber: `PO-RED-${suffix}`,
        supplierId: sup.id,
        destinationWarehouseId: whMum.id,
        status: "UNCONFIRMED",
        orderDate: anchor,
      },
    });
    await prisma.purchaseOrderItem.create({
      data: {
        organizationId: orgAId,
        purchaseOrderId: redPo.id,
        skuId: skuExcess.id,
        orderedQty: 100,
        unitCost: 150,
      },
    });

    // Sales history rows: 30d for SKU-EX-01 (declining: prior=6/day, last 14d=2/day), 30d of 0 sales for SKU-NM-02, 2d for SKU-MH-03, 30d for SKU-NC-04
    const salesRows: Array<{
      organizationId: string;
      skuId: string;
      warehouseId: string;
      salesDate: Date;
      unitsSold: number;
    }> = [];
    for (let d = 0; d < 30; d++) {
      const dt = isoDayOffset(anchor, -d);
      salesRows.push({
        organizationId: orgAId,
        skuId: skuExcess.id,
        warehouseId: whMum.id,
        salesDate: dt,
        unitsSold: d < 14 ? 2 : 6,
      });
      salesRows.push({
        organizationId: orgAId,
        skuId: skuNonMoving.id,
        warehouseId: whMum.id,
        salesDate: dt,
        unitsSold: 0,
      });
      salesRows.push({
        organizationId: orgAId,
        skuId: skuNoCost.id,
        warehouseId: whMum.id,
        salesDate: dt,
        unitsSold: 2,
      });
    }
    for (let d = 0; d < 2; d++) {
      salesRows.push({
        organizationId: orgAId,
        skuId: skuMissingHist.id,
        warehouseId: whMum.id,
        salesDate: isoDayOffset(anchor, -d),
        unitsSold: 5,
      });
    }
    await prisma.salesDaily.createMany({ data: salesRows });

    // Historical movement 95 days ago on SKU-NM-02 -> 90+ days age bucket
    await prisma.inventoryMovement.create({
      data: {
        organizationId: orgAId,
        skuId: skuNonMoving.id,
        warehouseId: whMum.id,
        movementType: "RECEIPT",
        quantityDelta: 120,
        occurredAt: isoDayOffset(anchor, -95),
      },
    });

    // Run Excess Analysis
    const runRes = await agentA
      .post("/api/v1/excess-inventory/run")
      .set("x-csrf-token", csrfA)
      .send({ asOfDate: anchor.toISOString(), costBasisPreference: "LATEST_SKU_COST" })
      .expect(201);

    expect(runRes.body.nonMovingCount).toBe(1);
    expect(runRes.body.missingHistoryCount).toBeGreaterThanOrEqual(1);

    // Dashboard checks (AVAILABLE vs ON_HAND quantity basis & missing cost honesty)
    const dashAvail = await agentA
      .get("/api/v1/excess-inventory/dashboard?quantityBasis=AVAILABLE")
      .expect(200);
    // Costed excess: 300*150 (45000) + 120*80 (9600) = 54,600 (SKU-NC-04 250 units kept in totalExcessUnits=670, missingCostPositionsCount >= 1)
    expect(dashAvail.body.totalExcessUnits).toBe(670);
    expect(dashAvail.body.totalExcessValue).toBe(54600);
    expect(dashAvail.body.missingCostPositionsCount).toBeGreaterThanOrEqual(1);
    expect(dashAvail.body.nonMovingSkuCount).toBe(1);
    expect(dashAvail.body.decliningDemandCount).toBe(1);

    // Verify items details
    const itemsRes = await agentA
      .get("/api/v1/excess-inventory/items?page=1&pageSize=50")
      .expect(200);
    const bySku = new Map(
      (itemsRes.body.items as Array<Record<string, unknown>>)
        .filter((i) => i.warehouseCode === "MUM-01")
        .map((i) => [String(i.skuCode), i]),
    );

    const ex01 = bySku.get("SKU-EX-01")!;
    expect(ex01.excessUnits).toBe(300);
    expect(ex01.excessValueAmount).toBe(45000);
    expect(ex01.costBasis).toBe("LANDED");
    expect(ex01.isDecliningDemand).toBe(true);
    const actionsEx = (ex01.suggestedActions as Array<{ actionType: string }>).map(
      (a) => a.actionType,
    );
    expect(actionsEx).toContain("STOP_OR_REDUCE_PURCHASING");
    expect(actionsEx).toContain("CONSIDER_WAREHOUSE_TRANSFER");
    expect(actionsEx).toContain("REVIEW_DEMAND");

    const nm02 = bySku.get("SKU-NM-02")!;
    expect(nm02.classification).toBe("NON_MOVING");
    expect(nm02.ageBucket).toBe("90+ days");

    const mh03 = bySku.get("SKU-MH-03")!;
    expect(mh03.classification).toBe("MISSING_SALES_HISTORY");
    expect(mh03.isNonMoving).toBe(false);

    const nc04 = bySku.get("SKU-NC-04")!;
    expect(nc04.excessUnits).toBe(250);
    expect(nc04.excessValueAmount).toBeNull();

    // Record audited decision action
    const exId = ex01.id as string;
    const actRes = await agentA
      .post(`/api/v1/excess-inventory/items/${exId}/action`)
      .set("x-csrf-token", csrfA)
      .send({
        actionType: "STOP_OR_REDUCE_PURCHASING",
        decision: "ACCEPTED",
        note: "Cancel unconfirmed PO-RED",
      })
      .expect(201);
    expect(actRes.body.decision).toBe("ACCEPTED");

    // Tenant isolation & RBAC
    const orgBDash = await agentB
      .get("/api/v1/excess-inventory/dashboard")
      .expect(200);
    expect(orgBDash.body.totalExcessUnits).toBe(0);
    await agentB
      .post(`/api/v1/excess-inventory/items/${exId}/action`)
      .set("x-csrf-token", csrfB)
      .send({
        actionType: "REVIEW_DEMAND",
        decision: "REVIEWED",
      })
      .expect(404);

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
        fullName: "Excess Viewer A",
        organizationName: `Excess Viewer Temp ${suffix}`,
      })
      .expect(201);
    createdOrgIds.push(vReg.body.user.activeOrganization.organizationId as string);
    await viewerAgent
      .post("/api/v1/organizations/invitations/accept")
      .set("x-csrf-token", vReg.body.csrfToken)
      .send({ token: inv.body.devPreviewToken })
      .expect(200);

    await viewerAgent
      .post("/api/v1/excess-inventory/run")
      .set("x-csrf-token", vReg.body.csrfToken)
      .send({})
      .expect(403);
    await viewerAgent.get("/api/v1/excess-inventory/dashboard").expect(200);
  });
});
