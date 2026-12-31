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

describe("Stage 8 Demand Forecasting, WAPE & Stockout Intelligence (integration)", () => {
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

  it("computes clean moving averages, WAPE accuracy, time-phased risk labels, read-only hypothetical simulation, RBAC, and tenant isolation", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `fc-owner-a-${suffix}@example.in`;
    const ownerBEmail = `fc-owner-b-${suffix}@example.in`;
    const viewerAEmail = `fc-viewer-a-${suffix}@example.in`;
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
        organizationName: `Forecast Brand A ${suffix}`,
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
        organizationName: `Forecast Brand B ${suffix}`,
      })
      .expect(201);
    const csrfB = regB.body.csrfToken as string;
    createdOrgIds.push(regB.body.user.activeOrganization.organizationId as string);

    const anchor = new Date("2026-12-17T12:00:00.000Z");

    // Seed Org A master data + Stage 8 scenarios directly without mutating Stage 7 seedDevInventoryScenarios
    const [whBlr, whMum, category, supplier, sourceSys] = await Promise.all([
      prisma.warehouse.create({
        data: {
          organizationId: orgAId,
          code: "BLR-01",
          name: "Bengaluru FC",
          city: "Bengaluru",
          state: "KA",
        },
      }),
      prisma.warehouse.create({
        data: {
          organizationId: orgAId,
          code: "MUM-01",
          name: "Mumbai FC",
          city: "Mumbai",
          state: "MH",
        },
      }),
      prisma.productCategory.create({
        data: {
          organizationId: orgAId,
          code: "SERUMS",
          name: "Skin Serums",
        },
      }),
      prisma.supplier.create({
        data: {
          organizationId: orgAId,
          code: "SUP-IN-01",
          name: "Hindustan Actives",
          defaultLeadTimeDays: 10,
        },
      }),
      prisma.sourceSystem.create({
        data: {
          organizationId: orgAId,
          code: "UNICOMMERCE",
          name: "Unicommerce WMS",
          type: "UNICOMMERCE",
        },
      }),
    ]);

    const prod = await prisma.product.create({
      data: {
        organizationId: orgAId,
        productCode: "PROD-SERUM",
        name: "Active Face Serum",
        categoryId: category.id,
      },
    });

    const createSku = async (
      skuCode: string,
      name: string,
      safetyStockDays: number,
      leadTimeDays: number | null,
    ) => {
      const sku = await prisma.sKU.create({
        data: {
          organizationId: orgAId,
          productId: prod.id,
          skuCode,
          name,
          safetyStockDays,
          unitCost: 120,
        },
      });
      if (leadTimeDays !== null) {
        await prisma.supplierSKU.create({
          data: {
            organizationId: orgAId,
            supplierId: supplier.id,
            skuId: sku.id,
            supplierSkuRef: `SUP-${skuCode}`,
            unitCost: 120,
            leadTimeDays,
            isPrimary: true,
          },
        });
      }
      return sku;
    };

    const skuCrit = await createSku("FC-CRIT-01", "Critical Vitamin C", 5, 10);
    const skuHigh = await createSku("FC-HIGH-02", "High Niacinamide", 2, 10);
    const skuMed = await createSku("FC-MED-03", "Medium Retinol", 2, 5);
    const skuHealthy = await createSku("FC-HLTH-04", "Healthy Cleanser", 1, 3);
    const skuZeroWape = await createSku("FC-ZWAPE-05", "Zero Holdout WAPE", 3, 7);
    const skuShort = await createSku("FC-SHORT-06", "Short History Gel", 5, 10);

    await prisma.organization.update({
      where: { id: orgAId },
      data: {
        minHistoryDaysForForecast: 14,
        defaultSafetyStockDays: 5,
        stockoutHorizonDays: 30,
        stockoutHighRiskBufferPct: 20,
      },
    });

    const snapToday = await prisma.inventorySnapshot.create({
      data: {
        organizationId: orgAId,
        warehouseId: whBlr.id,
        sourceSystemId: sourceSys.id,
        snapshotAt: anchor,
      },
    });
    const snapMum = await prisma.inventorySnapshot.create({
      data: {
        organizationId: orgAId,
        warehouseId: whMum.id,
        sourceSystemId: sourceSys.id,
        snapshotAt: anchor,
      },
    });
    // Zero-stock historical snapshot for suppression detection on day -10
    const snapZeroHist = await prisma.inventorySnapshot.create({
      data: {
        organizationId: orgAId,
        warehouseId: whBlr.id,
        sourceSystemId: sourceSys.id,
        snapshotAt: isoDayOffset(anchor, -10),
      },
    });

    await prisma.inventorySnapshotItem.createMany({
      data: [
        {
          organizationId: orgAId,
          snapshotId: snapZeroHist.id,
          skuId: skuCrit.id,
          warehouseId: whBlr.id,
          onHandQty: 0,
          availableQty: 0,
        },
        // FC-CRIT-01: avail=30 (< ROP, runs out day 3 before 10d LT replenishment)
        {
          organizationId: orgAId,
          snapshotId: snapToday.id,
          skuId: skuCrit.id,
          warehouseId: whBlr.id,
          onHandQty: 30,
          availableQty: 30,
        },
        // MUM-01 has stock for FC-CRIT-01, but sales lack MUM-01 attribution!
        {
          organizationId: orgAId,
          snapshotId: snapMum.id,
          skuId: skuCrit.id,
          warehouseId: whMum.id,
          onHandQty: 200,
          availableQty: 200,
        },
        // FC-HIGH-02: avail=135, LT=10, SS=2, demand=10 -> ROP=120, buffer 20% = 144 -> HIGH
        {
          organizationId: orgAId,
          snapshotId: snapToday.id,
          skuId: skuHigh.id,
          warehouseId: whBlr.id,
          onHandQty: 135,
          availableQty: 135,
        },
        // FC-MED-03: avail=220, LT=5, SS=2, demand=10 -> ROP=70, buffer=84 -> depletes day 22 in 30d horizon -> MEDIUM
        {
          organizationId: orgAId,
          snapshotId: snapToday.id,
          skuId: skuMed.id,
          warehouseId: whBlr.id,
          onHandQty: 220,
          availableQty: 220,
        },
        // FC-HLTH-04: avail=50, demand=10 -> simple cover = 5d, BUT confirmed PO +500 arrives day +2 -> HEALTHY
        {
          organizationId: orgAId,
          snapshotId: snapToday.id,
          skuId: skuHealthy.id,
          warehouseId: whBlr.id,
          onHandQty: 50,
          availableQty: 50,
        },
        {
          organizationId: orgAId,
          snapshotId: snapToday.id,
          skuId: skuZeroWape.id,
          warehouseId: whBlr.id,
          onHandQty: 500,
          availableQty: 500,
        },
        {
          organizationId: orgAId,
          snapshotId: snapToday.id,
          skuId: skuShort.id,
          warehouseId: whBlr.id,
          onHandQty: 100,
          availableQty: 100,
        },
      ],
    });

    // Confirmed PO on FC-HLTH-04 arriving on +2 days for 500 units
    const onTimePo = await prisma.purchaseOrder.create({
      data: {
        organizationId: orgAId,
        poNumber: `PO-ON-TIME-${suffix}`,
        supplierId: supplier.id,
        destinationWarehouseId: whBlr.id,
        status: "CONFIRMED",
        orderDate: anchor,
        expectedDeliveryDate: isoDayOffset(anchor, 2),
      },
    });
    await prisma.purchaseOrderItem.create({
      data: {
        organizationId: orgAId,
        purchaseOrderId: onTimePo.id,
        skuId: skuHealthy.id,
        orderedQty: 500,
        unitCost: 120,
      },
    });

    // Historical sales rows across 30 days for BLR-01
    const dailyRows: Array<{
      organizationId: string;
      skuId: string;
      warehouseId: string;
      salesDate: Date;
      unitsSold: number;
    }> = [];

    for (let d = 0; d < 30; d++) {
      const date = isoDayOffset(anchor, -d);
      // FC-CRIT-01: day -10 suppressed (0 sales with 0 stock snapshot), all other 29 days = 10/day
      dailyRows.push({
        organizationId: orgAId,
        skuId: skuCrit.id,
        warehouseId: whBlr.id,
        salesDate: date,
        unitsSold: d === 10 ? 0 : 10,
      });
      // FC-HIGH-02, FC-MED-03, FC-HLTH-04: steady 10/day
      dailyRows.push(
        {
          organizationId: orgAId,
          skuId: skuHigh.id,
          warehouseId: whBlr.id,
          salesDate: date,
          unitsSold: 10,
        },
        {
          organizationId: orgAId,
          skuId: skuMed.id,
          warehouseId: whBlr.id,
          salesDate: date,
          unitsSold: 10,
        },
        {
          organizationId: orgAId,
          skuId: skuHealthy.id,
          warehouseId: whBlr.id,
          salesDate: date,
          unitsSold: 10,
        },
        // FC-ZWAPE-05: 0 actuals during holdout days (0..6), 10/day during training (7..29)
        {
          organizationId: orgAId,
          skuId: skuZeroWape.id,
          warehouseId: whBlr.id,
          salesDate: date,
          unitsSold: d <= 6 ? 0 : 10,
        },
      );
    }

    // FC-SHORT-06: only 3 sales days -> UNAVAILABLE
    for (let d = 0; d < 3; d++) {
      dailyRows.push({
        organizationId: orgAId,
        skuId: skuShort.id,
        warehouseId: whBlr.id,
        salesDate: isoDayOffset(anchor, -d),
        unitsSold: 12,
      });
    }
    await prisma.salesDaily.createMany({ data: dailyRows });

    // Cancelled order on FC-CRIT-01 (500 units) MUST be excluded; Return on day -1 (5 units) subtracted from gross
    const cancelOrd = await prisma.salesOrder.create({
      data: {
        organizationId: orgAId,
        orderNumber: `SO-CANCEL-${suffix}`,
        channel: "ALL",
        warehouseId: whBlr.id,
        orderDate: anchor,
        status: "CANCELLED",
      },
    });
    await prisma.salesOrderItem.create({
      data: {
        organizationId: orgAId,
        salesOrderId: cancelOrd.id,
        skuId: skuCrit.id,
        quantity: 500,
      },
    });
    expect(cancelOrd.id).toBeTruthy();

    await prisma.salesReturn.create({
      data: {
        organizationId: orgAId,
        skuId: skuCrit.id,
        warehouseId: whBlr.id,
        returnDate: isoDayOffset(anchor, -1),
        returnedQty: 5,
      },
    });

    // Reject invalid weighted MA weights summing to 1.1
    await agentA
      .post("/api/v1/forecasting/run")
      .set("x-csrf-token", csrfA)
      .send({
        method: "WEIGHTED_MA",
        weights: { ma7Weight: 0.5, ma30Weight: 0.3, ma60Weight: 0.3 },
        asOfDate: anchor.toISOString(),
      })
      .expect(400);

    // Run MA_30 deterministic forecasting + WAPE + Stockout Check
    const runRes = await agentA
      .post("/api/v1/forecasting/run")
      .set("x-csrf-token", csrfA)
      .send({
        method: "MA_30",
        planningHorizonDays: 30,
        highRiskBufferPct: 20,
        asOfDate: anchor.toISOString(),
      })
      .expect(201);

    expect(runRes.body.method).toBe("MA_30");
    expect(runRes.body.forecastsCount).toBeGreaterThanOrEqual(6);
    expect(runRes.body.stockoutCount).toBe(7); // 6 SKUs at BLR-01, plus FC-CRIT-01 at MUM-01. Pairs with no stock, sales or inbound are left out.

    // Inspect SKU-level forecast detail on FC-CRIT-01
    const critDetail = await agentA
      .get(`/api/v1/forecasting/sku/${skuCrit.id}`)
      .expect(200);
    const critSkuTotal = (critDetail.body.forecasts as Array<Record<string, unknown>>).find(
      (f) => f.scopeKey === "SKU_TOTAL",
    )!;
    // Gross = 29*10 = 290 (CANCELLED order 500 excluded), Return = 5 -> Net = 285 -> 285/30 = 9.5
    expect(critSkuTotal.grossUnitsSold).toBe(290);
    expect(critSkuTotal.returnedUnits).toBe(5);
    expect(critSkuTotal.stockoutSuppressedDays).toBe(1);
    expect(critSkuTotal.expectedDailyQty).toBe(9.5);
    expect(critSkuTotal.confidenceStatus).toBe("LOW_CONFIDENCE");

    // MUM-01 has no warehouse-attributed sales -> must warn WAREHOUSE_DEMAND_UNATTRIBUTED and remain UNAVAILABLE
    const critMum = (critDetail.body.forecasts as Array<Record<string, unknown>>).find(
      (f) => f.warehouseId === whMum.id,
    )!;
    expect(critMum.confidenceStatus).toBe("UNAVAILABLE");
    expect(critMum.expectedDailyQty).toBeNull();
    expect(
      (critMum.warnings as Array<{ code: string }>).some(
        (w) => w.code === "WAREHOUSE_DEMAND_UNATTRIBUTED",
      ),
    ).toBe(true);

    // Inspect WAPE results: FC-HIGH-02 is COMPUTED (0% on constant 10/day); FC-ZWAPE-05 is EXCLUDED_ZERO_DENOMINATOR
    const accRes = await agentA
      .get("/api/v1/forecasting/accuracy?page=1&pageSize=50")
      .expect(200);
    const accItems = accRes.body.items as Array<Record<string, unknown>>;
    const highAcc = accItems.find((a) => a.skuId === skuHigh.id)!;
    expect(highAcc.status).toBe("COMPUTED");
    expect(highAcc.wape).toBe(0);

    const zeroWapeAcc = accItems.find((a) => a.skuId === skuZeroWape.id)!;
    expect(zeroWapeAcc.status).toBe("EXCLUDED_ZERO_DENOMINATOR");
    expect(zeroWapeAcc.wape).toBeNull();

    // Inspect Stockout Risk Labels across all 5 categories
    const riskRes = await agentA
      .get("/api/v1/stockout-intelligence?page=1&pageSize=50")
      .expect(200);
    const riskItems = riskRes.body.items as Array<Record<string, unknown>>;
    const riskByKey = new Map(
      riskItems.map((r) => [`${String(r.skuCode)}:${String(r.warehouseCode)}`, r]),
    );

    expect(riskByKey.get("FC-CRIT-01:BLR-01")!.riskLabel).toBe("CRITICAL");
    expect(riskByKey.get("FC-CRIT-01:MUM-01")!.riskLabel).toBe("UNAVAILABLE");
    expect(riskByKey.get("FC-HIGH-02:BLR-01")!.riskLabel).toBe("HIGH");
    expect(riskByKey.get("FC-MED-03:BLR-01")!.riskLabel).toBe("MEDIUM");

    const healthyBlr = riskByKey.get("FC-HLTH-04:BLR-01")!;
    expect(healthyBlr.riskLabel).toBe("HEALTHY");
    expect(healthyBlr.simpleStockCoverDays).toBe(5);
    expect(healthyBlr.timePhasedStockoutDate).toBeNull();

    expect(riskByKey.get("FC-SHORT-06:BLR-01")!.riskLabel).toBe("UNAVAILABLE");

    // Hypothetical Scenario Simulator MUST NOT modify persisted DB records
    const beforeSnapshot = await prisma.stockoutRiskSnapshot.findUniqueOrThrow({
      where: {
        organizationId_skuId_warehouseId: {
          organizationId: orgAId,
          skuId: skuCrit.id,
          warehouseId: whBlr.id,
        },
      },
    });

    const simRes = await agentA
      .post("/api/v1/stockout-intelligence/simulate")
      .set("x-csrf-token", csrfA)
      .send({
        skuId: skuCrit.id,
        warehouseId: whBlr.id,
        demandGrowthPct: 50,
        hypotheticalInboundQty: 500,
        hypotheticalInboundDate: "2026-12-18",
        asOfDate: anchor.toISOString(),
      })
      .expect(201);

    expect(simRes.body.isHypothetical).toBe(true);
    expect(simRes.body.baseline.riskLabel).toBe("CRITICAL");
    expect(simRes.body.simulated.timePhasedStockoutDate).toBeNull();

    const afterSnapshot = await prisma.stockoutRiskSnapshot.findUniqueOrThrow({
      where: { id: beforeSnapshot.id },
    });
    expect(afterSnapshot.riskLabel).toBe(beforeSnapshot.riskLabel);
    expect(afterSnapshot.updatedAt.toISOString()).toBe(
      beforeSnapshot.updatedAt.toISOString(),
    );

    // Cross-tenant isolation: Org B sees zero data and gets 404 targeting Org A SKU
    const orgBForecasts = await agentB.get("/api/v1/forecasting").expect(200);
    expect(orgBForecasts.body.items).toHaveLength(0);

    await agentB
      .get(`/api/v1/stockout-intelligence/sku/${skuCrit.id}`)
      .expect(404);

    await agentB
      .post("/api/v1/stockout-intelligence/simulate")
      .set("x-csrf-token", csrfB)
      .send({ skuId: skuCrit.id, warehouseId: whBlr.id })
      .expect(404);

    // RBAC: VIEWER cannot POST /forecasting/run (403) but can read & run non-mutating simulator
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
        organizationName: `Viewer Temp ${suffix}`,
      })
      .expect(201);
    createdOrgIds.push(vReg.body.user.activeOrganization.organizationId as string);
    await viewerAgent
      .post("/api/v1/organizations/invitations/accept")
      .set("x-csrf-token", vReg.body.csrfToken)
      .send({ token: inv.body.devPreviewToken })
      .expect(200);

    await viewerAgent
      .post("/api/v1/forecasting/run")
      .set("x-csrf-token", vReg.body.csrfToken)
      .send({ method: "MA_30" })
      .expect(403);

    await viewerAgent.get("/api/v1/stockout-intelligence").expect(200);
    await viewerAgent
      .post("/api/v1/stockout-intelligence/simulate")
      .set("x-csrf-token", vReg.body.csrfToken)
      .send({ skuId: skuCrit.id, warehouseId: whBlr.id, demandGrowthPct: 10 })
      .expect(201);
  });
});
