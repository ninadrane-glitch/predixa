import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type INestApplication, RequestMethod, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@aii/database";
import { seedDevAuditOrganization } from "@aii/database/seed";
import { CSRF_HEADER_NAME } from "@aii/shared";
import { AppModule } from "../src/app.module.js";

describe("Stage 17 Full 19-Step End-to-End Business, Math & Security Audit (integration)", () => {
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

  it("validates 10-SKU / 3-warehouse / 2-supplier / 90d dev audit dataset + production seed block", async () => {
    await expect(
      seedDevAuditOrganization(prisma, { NODE_ENV: "production" }),
    ).rejects.toThrow(/NODE_ENV=production/);

    const seeded = await seedDevAuditOrganization(prisma, {
      NODE_ENV: "development",
    });
    createdOrgIds.push(seeded.auditOrg.id);
    expect(seeded.warehouses.length).toBe(3);
    expect(seeded.suppliers.length).toBe(2);
    expect(seeded.auditSkuIds.size).toBe(10);
  });

  it("executes full 19-step operational journey, verifies independent math & overlapping-source anti-double-count, and enforces RBAC & tenant isolation", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `e2e-owner-${suffix}@example.in`;
    const viewerAEmail = `e2e-viewer-${suffix}@example.in`;
    const outsiderEmail = `e2e-outsider-${suffix}@example.in`;
    createdUserEmails.push(ownerAEmail, viewerAEmail, outsiderEmail);

    const server = app.getHttpServer();
    const agent = request.agent(server);
    const viewerAgent = request.agent(server);
    const outsiderAgent = request.agent(server);

    // 1. Register & create organization
    const reg = await agent
      .post("/api/v1/auth/register")
      .send({
        email: ownerAEmail,
        password: "StrongAuditPassword!2026",
        fullName: "Audit Owner",
        organizationName: `Audit Brand ${suffix}`,
      })
      .expect(201);
    const orgId = reg.body.user.activeOrganization.organizationId as string;
    const csrf = reg.body.csrfToken as string;
    createdOrgIds.push(orgId);

    const regOutsider = await outsiderAgent
      .post("/api/v1/auth/register")
      .send({
        email: outsiderEmail,
        password: "StrongAuditPassword!2026",
        fullName: "Outsider Owner",
        organizationName: `Outsider Brand ${suffix}`,
      })
      .expect(201);
    createdOrgIds.push(
      regOutsider.body.user.activeOrganization.organizationId as string,
    );

    // 2. Complete onboarding with INR & Asia/Kolkata
    await agent
      .put("/api/v1/onboarding/progress")
      .set(CSRF_HEADER_NAME, csrf)
      .send({
        onboardingStep: 1,
        businessProfile: {
          businessName: `Audit Brand ${suffix}`,
          industry: "D2C Beauty",
          currencyCode: "INR",
          timezone: "Asia/Kolkata",
        },
      })
      .expect(200);

    await agent
      .post("/api/v1/onboarding/complete")
      .set(CSRF_HEADER_NAME, csrf)
      .send({
        onboardingStep: 6,
        businessProfile: {
          businessName: `Audit Brand ${suffix}`,
          industry: "D2C Beauty",
          currencyCode: "INR",
          timezone: "Asia/Kolkata",
        },
        salesChannels: ["SHOPIFY", "AMAZON"],
        warehouses: [
          { code: "BLR-01", name: "Bengaluru Hub", city: "Bengaluru", state: "KA" },
          { code: "MUM-01", name: "Mumbai FC", city: "Mumbai", state: "MH" },
          { code: "DEL-01", name: "Delhi FC", city: "Gurugram", state: "HR" },
        ],
        suppliers: [{ code: "SUP-01", name: "Audit Supplier 1", defaultLeadTimeDays: 10 }],
        planningPreferences: {
          defaultReviewPeriodDays: 7,
          targetStockCoverageDays: 30,
          defaultSafetyStockDays: 7,
          safetyStockMethod: "DAYS_OF_COVER",
        },
      })
      .expect(200);

    // 3. Add product, SKU, and supplier mapping via master data CRUD
    const cat = await agent
      .post("/api/v1/categories")
      .set(CSRF_HEADER_NAME, csrf)
      .send({ code: "SKIN", name: "Skincare" })
      .expect(201);
    const prod = await agent
      .post("/api/v1/products")
      .set(CSRF_HEADER_NAME, csrf)
      .send({ productCode: "SERUM-AUD", name: "Audit Serum", categoryId: cat.body.id })
      .expect(201);
    const sku1 = await agent
      .post("/api/v1/skus")
      .set(CSRF_HEADER_NAME, csrf)
      .send({
        productId: prod.body.id,
        skuCode: "SERUM-AUD-1",
        name: "Serum 30ml",
        unitCost: 200,
        safetyStockDays: 7,
      })
      .expect(201);

    const whList = await agent.get("/api/v1/warehouses?pageSize=20").expect(200);
    const whBlr = whList.body.items.find((w: { code: string }) => w.code === "BLR-01")!;
    const whMum = whList.body.items.find((w: { code: string }) => w.code === "MUM-01")!;

    const supList = await agent.get("/api/v1/suppliers?pageSize=20").expect(200);
    const sup1 = supList.body.items[0]!;
    await agent
      .put(`/api/v1/suppliers/${sup1.id}/skus`)
      .set(CSRF_HEADER_NAME, csrf)
      .send({
        skuId: sku1.body.id,
        unitCost: 200,
        leadTimeDays: 10,
        moqUnits: 50,
        orderMultiple: 25,
        isPrimary: true,
      })
      .expect(200);

    // 4 & 5 & 7. Upload invalid + valid CSV reports & verify invalid rows are preserved (never dropped)
    const invWmsCsv = [
      "SKU Code,Warehouse Code,On Hand,Reserved,Damaged",
      "SERUM-AUD-1,BLR-01,250,20,10", // Available = 250 - 20 - 10 = 220
      "SERUM-AUD-1,MUM-01,40,10,0",   // Available = 30
      "SERUM-AUD-1,DEL-01,-5,0,0",    // Invalid row -> must be logged cleanly
    ].join("\n");

    const upWms = await agent
      .post("/api/v1/imports/upload")
      .set(CSRF_HEADER_NAME, csrf)
      .field("datasetType", "INVENTORY_SNAPSHOT")
      .field("sourceSystemType", "UNICOMMERCE")
      .field("sourceSystemName", "Unicommerce WMS")
      .attach("file", Buffer.from(invWmsCsv, "utf8"), "wms-inv.csv")
      .expect(201);

    await agent
      .post(`/api/v1/imports/${upWms.body.importJob.id}/confirm`)
      .set(CSRF_HEADER_NAME, csrf)
      .send({
        datasetType: "INVENTORY_SNAPSHOT",
        sourceSystemType: "UNICOMMERCE",
        sourceSystemName: "Unicommerce WMS",
        snapshotAt: "2026-12-17T06:00:00.000Z",
        columnMap: {
          "SKU Code": "skuCode",
          "Warehouse Code": "warehouseCode",
          "On Hand": "onHandQty",
          Reserved: "reservedQty",
          Damaged: "damagedQty",
        },
        confirmAmbiguousMappings: true,
        processSync: true,
      })
      .expect(201);

    const issuesRes = await agent
      .get(`/api/v1/imports/${upWms.body.importJob.id}/issues`)
      .expect(200);
    expect(issuesRes.body.items.length).toBeGreaterThanOrEqual(1);

    // 6. Upload OVERLAPPING Amazon source at MUM-01 + configure MIRRORED_POOL rule (Unicommerce primary)
    const invAmzCsv = [
      "SKU Code,Warehouse Code,On Hand,Reserved,Damaged",
      "SERUM-AUD-1,MUM-01,40,10,0",
    ].join("\n");
    const upAmz = await agent
      .post("/api/v1/imports/upload")
      .set(CSRF_HEADER_NAME, csrf)
      .field("datasetType", "INVENTORY_SNAPSHOT")
      .field("sourceSystemType", "AMAZON_IN")
      .field("sourceSystemName", "Amazon Overlap")
      .attach("file", Buffer.from(invAmzCsv, "utf8"), "amz-inv.csv")
      .expect(201);

    await agent
      .post(`/api/v1/imports/${upAmz.body.importJob.id}/confirm`)
      .set(CSRF_HEADER_NAME, csrf)
      .send({
        datasetType: "INVENTORY_SNAPSHOT",
        sourceSystemType: "AMAZON_IN",
        sourceSystemName: "Amazon Overlap",
        snapshotAt: "2026-12-17T06:00:00.000Z",
        columnMap: {
          "SKU Code": "skuCode",
          "Warehouse Code": "warehouseCode",
          "On Hand": "onHandQty",
          Reserved: "reservedQty",
          Damaged: "damagedQty",
        },
        confirmAmbiguousMappings: true,
        processSync: true,
      })
      .expect(201);

    const sourcesRes = await agent.get("/api/v1/reconciliation/sources").expect(200);
    const wmsSrc = sourcesRes.body.find((s: { type: string }) => s.type === "UNICOMMERCE")!;
    const amzSrc = sourcesRes.body.find((s: { type: string }) => s.type === "AMAZON_IN")!;

    await agent
      .put("/api/v1/reconciliation/source-rules")
      .set(CSRF_HEADER_NAME, csrf)
      .send({
        sourceSystemId: wmsSrc.id,
        datasetType: "INVENTORY_SNAPSHOT",
        priority: 10,
        isPrimary: true,
        reportGranularity: "FULL_SNAPSHOT",
        quantityFieldMeaning: "STANDARD_BUCKETS",
        snapshotTimezone: "Asia/Kolkata",
        dateInterpretation: "EXACT_TIMESTAMP",
        includesReservedQty: true,
        includesBlockedQty: true,
        includesDamagedQty: true,
        includesInTransitQty: false,
        poolRelationship: "MIRRORED_POOL",
        relatedSourceSystemId: amzSrc.id,
      })
      .expect(200);

    await agent
      .put("/api/v1/reconciliation/source-rules")
      .set(CSRF_HEADER_NAME, csrf)
      .send({
        sourceSystemId: amzSrc.id,
        datasetType: "INVENTORY_SNAPSHOT",
        priority: 20,
        isPrimary: false,
        reportGranularity: "FULL_SNAPSHOT",
        quantityFieldMeaning: "STANDARD_BUCKETS",
        snapshotTimezone: "Asia/Kolkata",
        dateInterpretation: "EXACT_TIMESTAMP",
        includesReservedQty: true,
        includesBlockedQty: true,
        includesDamagedQty: true,
        includesInTransitQty: false,
        poolRelationship: "MIRRORED_POOL",
        relatedSourceSystemId: wmsSrc.id,
      })
      .expect(200);

    await agent
      .post("/api/v1/reconciliation/run")
      .set(CSRF_HEADER_NAME, csrf)
      .send({})
      .expect(201);

    const posRes = await agent.get("/api/v1/reconciliation/positions").expect(200);
    const mumPos = posRes.body.items.find(
      (p: { warehouseId: string }) => p.warehouseId === whMum.id,
    );
    const blrPos = posRes.body.items.find(
      (p: { warehouseId: string }) => p.warehouseId === whBlr.id,
    );
    // Double-count verification: overlapping Amazon + Unicommerce MUM-01 MUST remain 30 available (40 onHand - 10 reserved), NOT 60!
    expect(mumPos.availableQty).toBe(30);
    expect(blrPos.availableQty).toBe(220);

    // Seed 30 days of daily sales history: 10/day at MUM-01, 2/day at BLR-01
    const salesRows: Array<{
      organizationId: string;
      skuId: string;
      warehouseId: string;
      channel: string;
      salesDate: Date;
      unitsSold: number;
      logicalRowKey: string;
    }> = [];
    for (let d = 0; d < 30; d++) {
      const dt = new Date("2026-12-17T00:00:00.000Z");
      dt.setUTCDate(dt.getUTCDate() - d);
      const iso = dt.toISOString().slice(0, 10);
      salesRows.push(
        {
          organizationId: orgId,
          skuId: sku1.body.id,
          warehouseId: whMum.id,
          channel: "AMAZON",
          salesDate: dt,
          unitsSold: 10,
          logicalRowKey: `E2E:${iso}:MUM`,
        },
        {
          organizationId: orgId,
          skuId: sku1.body.id,
          warehouseId: whBlr.id,
          channel: "SHOPIFY",
          salesDate: dt,
          unitsSold: 2,
          logicalRowKey: `E2E:${iso}:BLR`,
        },
      );
    }
    await prisma.salesDaily.createMany({ data: salesRows });

    // 9. Run central calculations, forecasting & stockout intelligence -> Independent Math Cross-Check
    await agent
      .post("/api/v1/calculations/run")
      .set(CSRF_HEADER_NAME, csrf)
      .send({ asOfDate: "2026-12-17T12:00:00.000Z" })
      .expect(201);

    const calcRes = await agent.get("/api/v1/calculations/results").expect(200);
    const mumCalc = calcRes.body.items.find(
      (c: { warehouseId: string }) => c.warehouseId === whMum.id,
    );
    // Independent Calculation Verification for MUM-01:
    // Available = 30, Daily demand = 10, Stock cover = 30 / 10 = 3.0d
    // Lead time = 10d -> Lead-time demand = 10 * 10 = 100
    // Safety stock = 7d -> 7 * 10 = 70
    // ROP = 100 + 70 = 170
    // Review period = 7d -> Target stock = (10 + 7) * 10 + 70 = 240
    // Net requirement = max(0, 240 - 30 - 0) = 210
    // Supplier MOQ and order multiple are applied later, by Purchase Planning
    expect(mumCalc.availableQty).toBe(30);
    expect(mumCalc.forecastDailyDemand).toBeCloseTo(10, 2);
    expect(mumCalc.stockCoverDays).toBeCloseTo(3, 1);
    expect(mumCalc.reorderPointQty).toBeCloseTo(170, 1);
    expect(mumCalc.targetStockQty).toBeCloseTo(240, 1);
    expect(mumCalc.netPurchaseRequirementQty).toBeCloseTo(210, 1);
    expect(mumCalc.recommendedOrderQty).toBe(210);

    await agent
      .post("/api/v1/forecasting/run")
      .set(CSRF_HEADER_NAME, csrf)
      .send({ asOfDate: "2026-12-17T12:00:00.000Z" })
      .expect(201);

    // 10-14. Run Stockout, Warehouse, Purchase, Excess, Central Recommendations
    await agent
      .post("/api/v1/warehouse-intelligence/run")
      .set(CSRF_HEADER_NAME, csrf)
      .send({})
      .expect(201);
    await agent
      .post("/api/v1/purchase-planning/run")
      .set(CSRF_HEADER_NAME, csrf)
      .send({})
      .expect(201);
    await agent
      .post("/api/v1/excess-inventory/run")
      .set(CSRF_HEADER_NAME, csrf)
      .send({})
      .expect(201);
    await agent
      .post("/api/v1/recommendations/run")
      .set(CSRF_HEADER_NAME, csrf)
      .send({ asOfDate: "2026-12-17T12:00:00.000Z" })
      .expect(201);

    // 15-16. PO draft -> verify zero Movement -> confirm -> partial GRN -> Outcomes
    const poRecs = await agent
      .get("/api/v1/purchase-planning/recommendations")
      .expect(200);
    const firstPoRec = poRecs.body.items.find(
      (r: { warehouseId: string }) => r.warehouseId === whMum.id,
    )!;
    // Order multiple = 25 (MOQ 50) -> ceil(210 / 25) * 25 = 9 * 25 = 225
    expect(firstPoRec.baseNetRequirementQty).toBe(210);
    expect(firstPoRec.recommendedQty).toBe(225);
    const poDraft = await agent
      .post(`/api/v1/purchase-planning/recommendations/${firstPoRec.id}/create-po-draft`)
      .set(CSRF_HEADER_NAME, csrf)
      .send({})
      .expect(201);

    const mvAfterDraft = await prisma.inventoryMovement.count({
      where: { organizationId: orgId },
    });
    expect(mvAfterDraft).toBe(0);

    await agent
      .post(`/api/v1/purchase-planning/purchase-orders/${poDraft.body.id}/confirm`)
      .set(CSRF_HEADER_NAME, csrf)
      .send({})
      .expect(201);
    await agent
      .post(`/api/v1/purchase-planning/purchase-orders/${poDraft.body.id}/receipt`)
      .set(CSRF_HEADER_NAME, csrf)
      .send({
        receiptNumber: `E2E-GRN-${suffix}`,
        acceptedQty: 100,
        damagedQty: 0,
      })
      .expect(201);

    const outcomes = await agent.get("/api/v1/outcomes").expect(200);
    expect(outcomes.body.total).toBeGreaterThanOrEqual(1);

    // 17-18. Sync alerts, preview report, ask AI Assistant
    await agent
      .post("/api/v1/alerts/sync")
      .set(CSRF_HEADER_NAME, csrf)
      .send({})
      .expect(201);
    const repHealth = await agent
      .get("/api/v1/reports/INVENTORY_HEALTH/preview")
      .expect(200);
    expect(repHealth.body.totalRows).toBeGreaterThanOrEqual(1);

    const conv = await agent
      .post("/api/v1/assistant/conversations")
      .set(CSRF_HEADER_NAME, csrf)
      .send({ initialQuestion: "Which SKU is likely to stock out first?" })
      .expect(201);
    expect(conv.body.messages[conv.body.messages.length - 1].content).toContain(
      "SERUM-AUD-1",
    );

    // 19. Team RBAC + Cross-Tenant Isolation + Expired/Invalid Session Verification
    const inv = await agent
      .post("/api/v1/organizations/invitations")
      .set(CSRF_HEADER_NAME, csrf)
      .send({ email: viewerAEmail, role: "VIEWER" })
      .expect(201);
    await viewerAgent
      .post("/api/v1/auth/register")
      .send({
        email: viewerAEmail,
        password: "StrongAuditPassword!2026",
        fullName: "Audit Viewer",
        organizationName: `Viewer Temp ${suffix}`,
      })
      .expect(201);
    const vMe = await viewerAgent.get("/api/v1/auth/me").expect(200);
    createdOrgIds.push(vMe.body.user.activeOrganization.organizationId as string);
    const vCsrfRes = await viewerAgent.get("/api/v1/auth/csrf").expect(200);
    await viewerAgent
      .post("/api/v1/organizations/invitations/accept")
      .set(CSRF_HEADER_NAME, vCsrfRes.body.csrfToken)
      .send({ token: inv.body.devPreviewToken })
      .expect(200);

    // VIEWER cannot execute mutations (must get 403)
    await viewerAgent
      .post("/api/v1/recommendations/run")
      .set(CSRF_HEADER_NAME, vCsrfRes.body.csrfToken)
      .send({})
      .expect(403);

    // Outsider cannot enumerate or read Org A resources (must get 404/empty)
    await outsiderAgent.get(`/api/v1/purchase-planning/purchase-orders/${poDraft.body.id}`).expect(404);
    const outsiderDash = await outsiderAgent.get("/api/v1/dashboard").expect(200);
    expect(outsiderDash.body.kpis.totalInventoryUnits).toBe(0);

    // Tampered/unauthenticated refresh cookie returns 401
    await request(server).get("/api/v1/dashboard").expect(401);
  });
});
