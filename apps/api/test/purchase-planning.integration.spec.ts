import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type INestApplication, RequestMethod, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@aii/database";
import { AppModule } from "../src/app.module.js";

describe("Stage 10 Purchase Planning & PO Receipt Lifecycle (integration)", () => {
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

  it("applies MOQ/multiple/MOV, excludes cancelled POs, supports supplier switching, updates stock ONLY on receipts, blocks duplicates, and enforces RBAC & tenant isolation", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `po-owner-a-${suffix}@example.in`;
    const ownerBEmail = `po-owner-b-${suffix}@example.in`;
    const viewerAEmail = `po-viewer-a-${suffix}@example.in`;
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
        fullName: "PO Owner A",
        organizationName: `PO Brand A ${suffix}`,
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
        fullName: "PO Owner B",
        organizationName: `PO Brand B ${suffix}`,
      })
      .expect(201);
    const csrfB = regB.body.csrfToken as string;
    createdOrgIds.push(regB.body.user.activeOrganization.organizationId as string);

    await prisma.organization.update({
      where: { id: orgAId },
      data: { defaultReviewPeriodDays: 2, defaultSafetyStockDays: 5 },
    });

    const anchor = new Date("2026-12-17T12:00:00.000Z");

    const [whBlr, whSrc, supA, supB] = await Promise.all([
      prisma.warehouse.create({
        data: {
          organizationId: orgAId,
          code: "BLR-01",
          name: "Bengaluru FC",
        },
      }),
      prisma.warehouse.create({
        data: {
          organizationId: orgAId,
          code: "MUM-01",
          name: "Mumbai Hub",
        },
      }),
      prisma.supplier.create({
        data: {
          organizationId: orgAId,
          code: "SUP-ALPHA",
          name: "Alpha Labs",
          defaultLeadTimeDays: 10,
          minOrderValue: 8000,
        },
      }),
      prisma.supplier.create({
        data: {
          organizationId: orgAId,
          code: "SUP-BETA",
          name: "Beta Formulators",
          defaultLeadTimeDays: 5,
        },
      }),
    ]);

    const sku = await prisma.sKU.create({
      data: {
        organizationId: orgAId,
        skuCode: "SERUM-30ML",
        name: "Vitamin C Serum 30ml",
        unitCost: 100,
        safetyStockDays: 5,
      },
    });

    // Primary Sup A: LT=10d, MOQ=50, mult=25, MOV=8000, unitCost=100
    // Alt Sup B: LT=5d, MOQ=20, mult=10, unitCost=120
    await prisma.supplierSKU.createMany({
      data: [
        {
          organizationId: orgAId,
          supplierId: supA.id,
          skuId: sku.id,
          unitCost: 100,
          moqUnits: 50,
          orderMultiple: 25,
          minOrderValue: 8000,
          leadTimeDays: 10,
          isPrimary: true,
        },
        {
          organizationId: orgAId,
          supplierId: supB.id,
          skuId: sku.id,
          unitCost: 120,
          moqUnits: 20,
          orderMultiple: 10,
          leadTimeDays: 5,
          isPrimary: false,
        },
      ],
    });

    // Seed CalculationResult: available=30, demand=10/d, safety=50
    // Open CONFIRMED PO-OPEN = ordered 100 - received 40 - cancelled 10 = 50 (with overdue ETA -> delayed!)
    // Open CANCELLED PO-CANC = 500 (MUST BE EXCLUDED)
    // Approved incoming StockTransfer = 20
    // For Sup A (LT=10, rev=2): target = 10*(10+2)+50 = 170.
    // Base net = 170 - 30 avail - 50 PO - 20 transfer = 70 -> MOQ 50 ok -> Mult 25 -> 75 -> MOV 8000 @ 100 = 80 -> Mult 25 -> 100 units (INR 10,000)!
    const run = await prisma.calculationRun.create({
      data: {
        organizationId: orgAId,
        triggeredByUserId: userAId,
        formulaVersion: "2026.12.1",
        asOfDate: anchor,
        totalPositionsEvaluated: 1,
        computedCount: 1,
      },
    });
    await prisma.inventoryCalculationResult.create({
      data: {
        organizationId: orgAId,
        calculationRunId: run.id,
        skuId: sku.id,
        warehouseId: whBlr.id,
        onHandQty: 30,
        reservedQty: 0,
        damagedQty: 0,
        blockedQty: 0,
        availableQty: 30,
        inTransitQty: 0,
        eligibleInboundQty: 70,
        forecastDailyDemand: 10,
        safetyStockQty: 50,
        stockCoverDays: 3,
        targetStockQty: 170,
        netPurchaseRequirementQty: 70,
        status: "COMPUTED",
        traceJson: {},
        calculatedAt: anchor,
      },
    });

    const openPo = await prisma.purchaseOrder.create({
      data: {
        organizationId: orgAId,
        poNumber: `PO-OPEN-${suffix}`,
        supplierId: supA.id,
        destinationWarehouseId: whBlr.id,
        status: "PARTIALLY_RECEIVED",
        orderDate: new Date("2026-12-01T00:00:00.000Z"),
        expectedDeliveryDate: new Date("2026-12-10T00:00:00.000Z"), // delayed!
      },
    });
    await prisma.purchaseOrderItem.create({
      data: {
        organizationId: orgAId,
        purchaseOrderId: openPo.id,
        skuId: sku.id,
        orderedQty: 100,
        receivedQty: 40,
        cancelledQty: 10,
        unitCost: 100,
      },
    });

    const cancPo = await prisma.purchaseOrder.create({
      data: {
        organizationId: orgAId,
        poNumber: `PO-CANC-${suffix}`,
        supplierId: supA.id,
        destinationWarehouseId: whBlr.id,
        status: "CANCELLED",
        orderDate: new Date("2026-12-02T00:00:00.000Z"),
      },
    });
    await prisma.purchaseOrderItem.create({
      data: {
        organizationId: orgAId,
        purchaseOrderId: cancPo.id,
        skuId: sku.id,
        orderedQty: 500,
        cancelledQty: 500,
        unitCost: 100,
      },
    });

    const incTransfer = await prisma.stockTransfer.create({
      data: {
        organizationId: orgAId,
        transferNumber: `TRF-INC-${suffix}`,
        sourceWarehouseId: whSrc.id,
        destinationWarehouseId: whBlr.id,
        status: "APPROVED",
        requestedAt: anchor,
      },
    });
    await prisma.stockTransferItem.create({
      data: {
        organizationId: orgAId,
        stockTransferId: incTransfer.id,
        skuId: sku.id,
        requestedQty: 20,
      },
    });

    // Historical closed PO with receipt to populate Sup A actual average lead time (9 days)
    const closedPo = await prisma.purchaseOrder.create({
      data: {
        organizationId: orgAId,
        poNumber: `PO-HIST-${suffix}`,
        supplierId: supA.id,
        destinationWarehouseId: whBlr.id,
        status: "FULLY_RECEIVED",
        orderDate: new Date("2026-11-01T00:00:00.000Z"),
      },
    });
    const closedPoItem = await prisma.purchaseOrderItem.create({
      data: {
        organizationId: orgAId,
        purchaseOrderId: closedPo.id,
        skuId: sku.id,
        orderedQty: 50,
        receivedQty: 50,
        unitCost: 100,
      },
    });
    await prisma.purchaseOrderReceipt.create({
      data: {
        organizationId: orgAId,
        purchaseOrderId: closedPo.id,
        purchaseOrderItemId: closedPoItem.id,
        warehouseId: whBlr.id,
        receiptNumber: `GRN-HIST-${suffix}`,
        acceptedQty: 50,
        receivedAt: new Date("2026-11-10T00:00:00.000Z"), // 9d actual LT
      },
    });

    // Run purchase planning
    await agentA
      .post("/api/v1/purchase-planning/run")
      .set("x-csrf-token", csrfA)
      .send({ asOfDate: anchor.toISOString() })
      .expect(201);

    const listRes = await agentA
      .get("/api/v1/purchase-planning/recommendations")
      .expect(200);
    const blrRec = (listRes.body.items as Array<Record<string, unknown>>).find(
      (r) => r.warehouseCode === "BLR-01",
    )!;

    expect(blrRec.supplierCode).toBe("SUP-ALPHA");
    expect(blrRec.baseNetRequirementQty).toBe(70); // 170 - 30 - 50 - 20
    expect(blrRec.recommendedQty).toBe(100); // MOQ/Multiple/MOV applied
    expect(blrRec.estimatedPurchaseValue).toBe(10000);
    expect(blrRec.actualAvgLeadTimeDays).toBe(9);
    expect(blrRec.delayedOpenPoCount).toBe(1);

    const recId = blrRec.id as string;

    // Switch supplier to Sup B: target = 10*(5+2)+50=120; net=120-30-50-20=20 -> MOQ 20, mult 10 -> 20 @ 120 = 2400
    const switched = await agentA
      .post(`/api/v1/purchase-planning/recommendations/${recId}/change-supplier`)
      .set("x-csrf-token", csrfA)
      .send({ supplierId: supB.id })
      .expect(201);
    expect(switched.body.supplierCode).toBe("SUP-BETA");
    expect(switched.body.recommendedQty).toBe(20);
    expect(switched.body.estimatedPurchaseValue).toBe(2400);

    // Edit Qty -> Review -> Approve -> Create PO Draft
    await agentA
      .patch(`/api/v1/purchase-planning/recommendations/${recId}/edit`)
      .set("x-csrf-token", csrfA)
      .send({ editedQty: 40 })
      .expect(200);
    await agentA
      .post(`/api/v1/purchase-planning/recommendations/${recId}/review`)
      .set("x-csrf-token", csrfA)
      .send({})
      .expect(201);
    await agentA
      .post(`/api/v1/purchase-planning/recommendations/${recId}/approve`)
      .set("x-csrf-token", csrfA)
      .send({})
      .expect(201);

    const draftPo = await agentA
      .post(
        `/api/v1/purchase-planning/recommendations/${recId}/create-po-draft`,
      )
      .set("x-csrf-token", csrfA)
      .send({})
      .expect(201);
    expect(draftPo.body.status).toBe("UNCONFIRMED");
    expect(draftPo.body.workflowStage).toBe("DRAFT");
    expect(draftPo.body.isAdvisoryOnly).toBe(true);
    const poId = draftPo.body.id as string;

    // Export CSV
    const csvRes = await agentA
      .get(`/api/v1/purchase-planning/purchase-orders/${poId}/export`)
      .expect(200);
    expect(csvRes.text).toContain("ADVISORY_DRAFT_EXPORT_NOT_SENT_EXTERNALLY");

    // Mark Raised -> Confirm -> Dispatch (Zero InventoryMovement before receipt!)
    await agentA
      .post(`/api/v1/purchase-planning/purchase-orders/${poId}/mark-raised`)
      .set("x-csrf-token", csrfA)
      .send({})
      .expect(201);

    await agentA
      .post(`/api/v1/purchase-planning/purchase-orders/${poId}/confirm`)
      .set("x-csrf-token", csrfA)
      .send({})
      .expect(201);

    await agentA
      .post(`/api/v1/purchase-planning/purchase-orders/${poId}/dispatch`)
      .set("x-csrf-token", csrfA)
      .send({})
      .expect(201);

    const movesBeforeReceipt = await prisma.inventoryMovement.count({
      where: { organizationId: orgAId, skuId: sku.id },
    });
    expect(movesBeforeReceipt).toBe(0);

    // Partial receipt (25 accepted, 5 damaged) -> status PARTIALLY_RECEIVED & InventoryMovement(+25)
    const partRes = await agentA
      .post(`/api/v1/purchase-planning/purchase-orders/${poId}/receipt`)
      .set("x-csrf-token", csrfA)
      .send({
        receiptNumber: `GRN-PART-${suffix}`,
        acceptedQty: 25,
        damagedQty: 5,
      })
      .expect(201);
    expect(partRes.body.status).toBe("PARTIALLY_RECEIVED");
    expect(partRes.body.totalReceivedQty).toBe(25);
    expect(partRes.body.totalOpenQty).toBe(15);

    // Duplicate receiptNumber blocked (409 Conflict)
    await agentA
      .post(`/api/v1/purchase-planning/purchase-orders/${poId}/receipt`)
      .set("x-csrf-token", csrfA)
      .send({
        receiptNumber: `GRN-PART-${suffix}`,
        acceptedQty: 5,
      })
      .expect(409);

    // Over-receipt > remaining open (15) blocked (400)
    await agentA
      .post(`/api/v1/purchase-planning/purchase-orders/${poId}/receipt`)
      .set("x-csrf-token", csrfA)
      .send({
        receiptNumber: `GRN-OVER-${suffix}`,
        acceptedQty: 20,
      })
      .expect(400);

    // Final receipt (15) -> FULLY_RECEIVED & total RECEIPT movements = 40
    const finalRes = await agentA
      .post(`/api/v1/purchase-planning/purchase-orders/${poId}/receipt`)
      .set("x-csrf-token", csrfA)
      .send({
        receiptNumber: `GRN-FINAL-${suffix}`,
        acceptedQty: 15,
      })
      .expect(201);
    expect(finalRes.body.status).toBe("FULLY_RECEIVED");

    const receiptMoves = await prisma.inventoryMovement.findMany({
      where: { organizationId: orgAId, skuId: sku.id, movementType: "RECEIPT" },
    });
    expect(receiptMoves.reduce((a, m) => a + m.quantityDelta, 0)).toBe(40);

    // Tenant isolation & RBAC
    const orgBList = await agentB
      .get("/api/v1/purchase-planning/recommendations")
      .expect(200);
    expect(orgBList.body.items).toHaveLength(0);
    await agentB
      .get(`/api/v1/purchase-planning/purchase-orders/${poId}`)
      .expect(404);
    await agentB
      .post(`/api/v1/purchase-planning/purchase-orders/${poId}/confirm`)
      .set("x-csrf-token", csrfB)
      .send({})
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
        fullName: "PO Viewer A",
        organizationName: `PO Viewer Temp ${suffix}`,
      })
      .expect(201);
    createdOrgIds.push(vReg.body.user.activeOrganization.organizationId as string);
    await viewerAgent
      .post("/api/v1/organizations/invitations/accept")
      .set("x-csrf-token", vReg.body.csrfToken)
      .send({ token: inv.body.devPreviewToken })
      .expect(200);

    await viewerAgent
      .post("/api/v1/purchase-planning/run")
      .set("x-csrf-token", vReg.body.csrfToken)
      .send({})
      .expect(403);
    await viewerAgent
      .get("/api/v1/purchase-planning/purchase-orders")
      .expect(200);
  });
});
