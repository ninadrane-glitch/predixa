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

describe("Stage 12 Central Recommendation Engine (integration)", () => {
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

  it("ingests all 5 intelligence engines, prevents duplicate recommendations, versions evidence changes, expires resolved issues, and enforces lifecycle/RBAC/tenant isolation", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `rec-owner-a-${suffix}@example.in`;
    const viewerAEmail = `rec-viewer-a-${suffix}@example.in`;
    const ownerBEmail = `rec-owner-b-${suffix}@example.in`;
    createdUserEmails.push(ownerAEmail, viewerAEmail, ownerBEmail);

    const server = app.getHttpServer();
    const agentA = request.agent(server);
    const viewerAgent = request.agent(server);
    const agentB = request.agent(server);

    const regA = await agentA
      .post("/api/v1/auth/register")
      .send({
        email: ownerAEmail,
        password: "OwnerPassword!2026",
        fullName: "Rec Owner A",
        organizationName: `Rec Brand A ${suffix}`,
      })
      .expect(201);
    const orgAId = regA.body.user.activeOrganization.organizationId as string;
    const ownerAUserId = regA.body.user.id as string;
    const csrfA = regA.body.csrfToken as string;
    createdOrgIds.push(orgAId);

    const regB = await agentB
      .post("/api/v1/auth/register")
      .send({
        email: ownerBEmail,
        password: "OwnerPassword!2026",
        fullName: "Rec Owner B",
        organizationName: `Rec Brand B ${suffix}`,
      })
      .expect(201);
    const orgBId = regB.body.user.activeOrganization.organizationId as string;
    createdOrgIds.push(orgBId);

    // Invite Viewer in Org A
    const inviteRes = await agentA
      .post("/api/v1/organizations/invitations")
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ email: viewerAEmail, role: "VIEWER" })
      .expect(201);

    await viewerAgent
      .post("/api/v1/auth/register")
      .send({
        email: viewerAEmail,
        password: "ViewerPassword!2026",
        fullName: "Rec Viewer A",
        organizationName: `Viewer Temp ${suffix}`,
      })
      .expect(201);

    const viewerMeBefore = await viewerAgent.get("/api/v1/auth/me").expect(200);
    createdOrgIds.push(
      viewerMeBefore.body.user.activeOrganization.organizationId as string,
    );

    const csrfViewerRes = await viewerAgent.get("/api/v1/auth/csrf").expect(200);
    const csrfViewer = csrfViewerRes.body.csrfToken as string;

    await viewerAgent
      .post("/api/v1/organizations/invitations/accept")
      .set(CSRF_HEADER_NAME, csrfViewer)
      .send({ token: inviteRes.body.devPreviewToken })
      .expect(200);

    // Seed Org A master data + snapshots across all 5 recommendation sources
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
          code: "SUP-REC",
          name: "Ayurveda Manufacturing Co",
          defaultLeadTimeDays: 12,
        },
      }),
    ]);

    await prisma.warehouseTransferLane.create({
      data: {
        organizationId: orgAId,
        sourceWarehouseId: whBlr.id,
        destinationWarehouseId: whMum.id,
        transitDays: 2,
        transferCostPerUnit: 12,
      },
    });

    const [skuCrit, skuHealthy, skuExcess, skuNoCost] = await Promise.all([
      prisma.sKU.create({
        data: {
          organizationId: orgAId,
          skuCode: "SKU-CRIT-01",
          name: "Critical Face Serum",
          unitCost: 250,
          sellingPrice: 699,
        },
      }),
      prisma.sKU.create({
        data: {
          organizationId: orgAId,
          skuCode: "SKU-OK-01",
          name: "Healthy Cleanser",
          unitCost: 120,
          sellingPrice: 399,
        },
      }),
      prisma.sKU.create({
        data: {
          organizationId: orgAId,
          skuCode: "SKU-EX-01",
          name: "Excess Hair Oil",
          unitCost: 180,
          sellingPrice: 499,
        },
      }),
      prisma.sKU.create({
        data: {
          organizationId: orgAId,
          skuCode: "SKU-NOCOST-01",
          name: "Missing Cost Moisturizer",
          unitCost: null,
        },
      }),
    ]);

    await prisma.supplierSKU.create({
      data: {
        organizationId: orgAId,
        supplierId: sup.id,
        skuId: skuCrit.id,
        unitCost: 250,
        leadTimeDays: 10,
        moqUnits: 50,
        orderMultiple: 10,
        isPrimary: true,
      },
    });

    const now = new Date("2026-12-18T10:00:00.000Z");
    const calcRun = await prisma.calculationRun.create({
      data: {
        organizationId: orgAId,
        triggeredByUserId: ownerAUserId,
        triggerType: "MANUAL",
        asOfDate: now,
        formulaVersion: "calc-engine-v1",
      },
    });

    // 1. Calculation results for SKU-CRIT (MUM needy + BLR surplus) & SKU-OK (healthy)
    await prisma.inventoryCalculationResult.createMany({
      data: [
        {
          organizationId: orgAId,
          calculationRunId: calcRun.id,
          skuId: skuCrit.id,
          warehouseId: whMum.id,
          onHandQty: 20,
          availableQty: 20,
          eligibleInboundQty: 0,
          forecastDailyDemand: 10,
          safetyStockQty: 50,
          stockCoverDays: 2,
          reorderPointQty: 150,
          targetStockQty: 350,
          netPurchaseRequirementQty: 330,
          recommendedOrderQty: 330,
          unitCost: 250,
          effectiveLeadTimeDays: 10,
          status: "COMPUTED",
          traceJson: {},
          calculatedAt: now,
        },
        {
          organizationId: orgAId,
          calculationRunId: calcRun.id,
          skuId: skuCrit.id,
          warehouseId: whBlr.id,
          onHandQty: 400,
          availableQty: 400,
          eligibleInboundQty: 0,
          forecastDailyDemand: 5,
          safetyStockQty: 30,
          stockCoverDays: 80,
          reorderPointQty: 80,
          targetStockQty: 200,
          netPurchaseRequirementQty: 0,
          unitCost: 250,
          effectiveLeadTimeDays: 10,
          status: "COMPUTED",
          traceJson: {},
          calculatedAt: now,
        },
        {
          organizationId: orgAId,
          calculationRunId: calcRun.id,
          skuId: skuHealthy.id,
          warehouseId: whBlr.id,
          onHandQty: 300,
          availableQty: 300,
          eligibleInboundQty: 0,
          forecastDailyDemand: 3,
          safetyStockQty: 20,
          stockCoverDays: 100,
          reorderPointQty: 50,
          targetStockQty: 120,
          netPurchaseRequirementQty: 0,
          unitCost: 120,
          effectiveLeadTimeDays: 7,
          status: "COMPUTED",
          traceJson: {},
          calculatedAt: now,
        },
      ],
    });

    // 2. StockoutRiskSnapshot for SKU-CRIT (CRITICAL in MUM, HEALTHY in BLR) & SKU-OK (HEALTHY)
    await prisma.stockoutRiskSnapshot.createMany({
      data: [
        {
          organizationId: orgAId,
          skuId: skuCrit.id,
          warehouseId: whMum.id,
          riskLabel: "CRITICAL",
          availableQty: 20,
          eligibleInboundQty: 0,
          forecastMethod: "MA_30",
          forecastDailyDemand: 10,
          simpleStockCoverDays: 2,
          daysUntilStockout: 2,
          timePhasedStockoutDate: new Date("2026-12-20T00:00:00.000Z"),
          firstShortageBeforeInbound: true,
          supplierLeadTimeDays: 10,
          planningHorizonDays: 30,
          projectedCurveJson: [],
          thresholdExplanation: "2d cover < 10d supplier lead time",
          warningsJson: [],
          calculatedAt: now,
        },
        {
          organizationId: orgAId,
          skuId: skuCrit.id,
          warehouseId: whBlr.id,
          riskLabel: "HEALTHY",
          availableQty: 400,
          eligibleInboundQty: 0,
          forecastMethod: "MA_30",
          forecastDailyDemand: 5,
          simpleStockCoverDays: 80,
          planningHorizonDays: 30,
          projectedCurveJson: [],
          thresholdExplanation: "80d cover healthy",
          warningsJson: [],
          calculatedAt: now,
        },
        {
          organizationId: orgAId,
          skuId: skuHealthy.id,
          warehouseId: whBlr.id,
          riskLabel: "HEALTHY",
          availableQty: 300,
          eligibleInboundQty: 0,
          forecastMethod: "MA_30",
          forecastDailyDemand: 3,
          simpleStockCoverDays: 100,
          planningHorizonDays: 30,
          projectedCurveJson: [],
          thresholdExplanation: "100d cover healthy",
          warningsJson: [],
          calculatedAt: now,
        },
      ],
    });

    // 3. ExcessInventorySnapshot for SKU-EX-01
    await prisma.excessInventorySnapshot.create({
      data: {
        organizationId: orgAId,
        skuId: skuExcess.id,
        warehouseId: whMum.id,
        classification: "EXCESS",
        isExcess: true,
        availableQty: 500,
        onHandQty: 500,
        targetStockQty: 150,
        excessUnits: 350,
        stockCoverDays: 120,
        unitCost: 180,
        costBasis: "LATEST_SKU_COST",
        excessValueAmount: 63_000,
        recentDailyDemand: 4.16,
        suggestedActionsJson: [
          {
            action: "STOP_OR_REDUCE_PURCHASING",
            rationale: "Stock exceeds target by 350 units.",
          },
        ],
        warningsJson: [],
        traceJson: {},
        calculatedAt: now,
      },
    });

    // 4. Overdue Purchase Order (SUPPLIER_RISK)
    const latePo = await prisma.purchaseOrder.create({
      data: {
        organizationId: orgAId,
        poNumber: `PO-LATE-${suffix}`,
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
        purchaseOrderId: latePo.id,
        skuId: skuCrit.id,
        orderedQty: 100,
        unitCost: 250,
      },
    });

    // 5. Open Reconciliation Conflict + Import Job Error + Missing Cost -> DATA_QUALITY_ISSUE
    await prisma.reconciliationConflict.create({
      data: {
        organizationId: orgAId,
        skuId: skuNoCost.id,
        warehouseId: whMum.id,
        status: "OPEN",
        conflictHash: `hash-${suffix}`,
        candidatesJson: [],
      },
    });
    await prisma.importJob.create({
      data: {
        organizationId: orgAId,
        uploadedByUserId: ownerAUserId,
        datasetType: "SALES_HISTORY",
        fileName: "sales-bad.csv",
        fileSizeBytes: 512,
        fileHash: `fhash-${suffix}`,
        status: "COMPLETED_WITH_ERRORS",
        totalRows: 10,
        validRows: 8,
        errorRows: 2,
      },
    });

    // Viewer cannot run engine (RBAC)
    await viewerAgent
      .post("/api/v1/recommendations/run")
      .set(CSRF_HEADER_NAME, csrfViewer)
      .send({})
      .expect(403);

    // Owner runs Central Recommendation Engine
    const run1 = await agentA
      .post("/api/v1/recommendations/run")
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ asOfDate: now.toISOString() })
      .expect(201);

    expect(run1.body.createdCount).toBeGreaterThanOrEqual(6);

    const list1 = await agentA
      .get("/api/v1/recommendations?pageSize=50")
      .expect(200);
    const items1 = list1.body.items as Array<{
      id: string;
      type: string;
      version: number;
      priorityScore: number;
      priorityReason: string;
      lifecycleStatus: string;
      issueKey: string;
    }>;

    const typesFound = new Set(items1.map((i) => i.type));
    expect(typesFound.has("STOCKOUT_RISK")).toBe(true);
    expect(typesFound.has("INTER_WAREHOUSE_TRANSFER")).toBe(true);
    expect(typesFound.has("PURCHASE_ORDER")).toBe(true);
    expect(typesFound.has("EXCESS_INVENTORY")).toBe(true);
    expect(typesFound.has("SUPPLIER_RISK")).toBe(true);
    expect(typesFound.has("DATA_QUALITY_ISSUE")).toBe(true);
    expect(typesFound.has("MONITOR_NO_ACTION")).toBe(true);

    // Repeat identical run -> 0 new records created, duplicates skipped
    const run2 = await agentA
      .post("/api/v1/recommendations/run")
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ asOfDate: now.toISOString() })
      .expect(201);
    expect(run2.body.createdCount).toBe(0);
    expect(run2.body.unchangedDedupedCount).toBe(run1.body.totalEvaluated);

    // Mutate underlying evidence for SKU-CRIT in MUM (available 20 -> 5, 0.5d cover) -> version bumps to 2 & evidenceHistory preserves v1 + v2
    await prisma.stockoutRiskSnapshot.update({
      where: {
        organizationId_skuId_warehouseId: {
          organizationId: orgAId,
          skuId: skuCrit.id,
          warehouseId: whMum.id,
        },
      },
      data: {
        availableQty: 5,
        daysUntilStockout: 0,
        simpleStockCoverDays: 0.5,
      },
    });
    const run3 = await agentA
      .post("/api/v1/recommendations/run")
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ asOfDate: new Date("2026-12-18T11:00:00.000Z").toISOString() })
      .expect(201);
    expect(run3.body.updatedVersionCount).toBeGreaterThanOrEqual(1);

    const stockoutRec = items1.find((i) => i.type === "STOCKOUT_RISK")!;
    const detailAfterUpdate = await agentA
      .get(`/api/v1/recommendations/${stockoutRec.id}`)
      .expect(200);
    expect(detailAfterUpdate.body.version).toBe(2);
    expect(detailAfterUpdate.body.evidenceHistory.length).toBe(2);
    expect(detailAfterUpdate.body.priorityReason).toContain("Urgency");

    // Cross-tenant isolation check (Org B gets 404 on Org A rec ID and empty list for its own org)
    const orgBList = await agentB.get("/api/v1/recommendations").expect(200);
    expect(orgBList.body.total).toBe(0);
    await agentB
      .get(`/api/v1/recommendations/${stockoutRec.id}`)
      .expect(404);

    // Full lifecycle transitions: NEW -> UNDER_REVIEW -> EDITED -> APPROVED -> IN_PROGRESS -> COMPLETED + Comment + Assign
    await agentA
      .post(`/api/v1/recommendations/${stockoutRec.id}/review`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ note: "Reviewed urgency with supply team" })
      .expect(201);

    const poRec = items1.find((i) => i.type === "PURCHASE_ORDER")!;
    const edited = await agentA
      .patch(`/api/v1/recommendations/${poRec.id}/edit`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ editedQty: 400, note: "Bumped for weekend promo" })
      .expect(200);
    expect(edited.body.lifecycleStatus).toBe("EDITED");
    expect(edited.body.effectiveQty).toBe(400);

    await agentA
      .post(`/api/v1/recommendations/${poRec.id}/assign`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ assigneeUserId: ownerAUserId, note: "Assigned buyer" })
      .expect(201);

    await agentA
      .post(`/api/v1/recommendations/${poRec.id}/comment`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ comment: "Confirmed supplier MOQ terms" })
      .expect(201);

    await agentA
      .post(`/api/v1/recommendations/${poRec.id}/approve`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ note: "Ready to raise PO manually" })
      .expect(201);

    await agentA
      .post(`/api/v1/recommendations/${poRec.id}/start`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({})
      .expect(201);

    const completed = await agentA
      .post(`/api/v1/recommendations/${poRec.id}/complete`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ note: "PO manually created in ERP" })
      .expect(201);
    expect(completed.body.lifecycleStatus).toBe("COMPLETED");

    // Invalid backward transition after COMPLETED rejected cleanly
    await agentA
      .post(`/api/v1/recommendations/${poRec.id}/approve`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({})
      .expect(400);

    // Resolve ReconciliationConflict -> rerun expires its open DATA_QUALITY_ISSUE
    await prisma.reconciliationConflict.updateMany({
      where: { organizationId: orgAId },
      data: { status: "RESOLVED_MANUALLY" },
    });
    const run4 = await agentA
      .post("/api/v1/recommendations/run")
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ asOfDate: new Date("2026-12-18T12:00:00.000Z").toISOString() })
      .expect(201);
    expect(run4.body.expiredCount).toBeGreaterThanOrEqual(1);
  });
});
