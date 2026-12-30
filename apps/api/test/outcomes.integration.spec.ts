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

describe("Stage 14 Purchase & Transfer Execution Tracking & Outcome Measurement (integration)", () => {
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

  it("tracks PO draft vs confirmation vs partial receipt, transfer dispatch/receipt discrepancy, edits preserving original values, rejection, cancellation, movements, and tenant isolation", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `out-owner-a-${suffix}@example.in`;
    const ownerBEmail = `out-owner-b-${suffix}@example.in`;
    createdUserEmails.push(ownerAEmail, ownerBEmail);

    const server = app.getHttpServer();
    const agentA = request.agent(server);
    const agentB = request.agent(server);

    const regA = await agentA
      .post("/api/v1/auth/register")
      .send({
        email: ownerAEmail,
        password: "OwnerPassword!2026",
        fullName: "Outcome Owner A",
        organizationName: `Outcome Brand A ${suffix}`,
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
        fullName: "Outcome Owner B",
        organizationName: `Outcome Brand B ${suffix}`,
      })
      .expect(201);
    createdOrgIds.push(
      regB.body.user.activeOrganization.organizationId as string,
    );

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
          code: "SUP-OUT",
          name: "Outcome Mfg Co",
          defaultLeadTimeDays: 7,
        },
      }),
    ]);

    const [skuPo, skuTr, skuRej, skuCan] = await Promise.all([
      prisma.sKU.create({
        data: {
          organizationId: orgAId,
          skuCode: "OUT-PO-1",
          name: "PO Serum",
          unitCost: 200,
        },
      }),
      prisma.sKU.create({
        data: {
          organizationId: orgAId,
          skuCode: "OUT-TR-1",
          name: "Transfer Oil",
          unitCost: 150,
        },
      }),
      prisma.sKU.create({
        data: {
          organizationId: orgAId,
          skuCode: "OUT-REJ-1",
          name: "Rejected Lotion",
          unitCost: 100,
        },
      }),
      prisma.sKU.create({
        data: {
          organizationId: orgAId,
          skuCode: "OUT-CAN-1",
          name: "Cancelled Balm",
          unitCost: 120,
        },
      }),
    ]);

    const now = new Date("2026-12-10T10:00:00.000Z");

    // Seed Purchase Recommendations (PO flow + Cancel PO flow + Rejected flow) + Transfer Recommendation
    const [recPo, recPoCancel, recRejected, recTr] = await Promise.all([
      prisma.recommendation.create({
        data: {
          organizationId: orgAId,
          type: "PURCHASE_ORDER",
          priorityScore: 88,
          priorityBand: "CRITICAL",
          confidenceStatus: "AVAILABLE",
          workflowStatus: "PROPOSED",
          lifecycleStatus: "NEW",
          createdByUserId: ownerAUserId,
          skuId: skuPo.id,
          warehouseId: whMum.id,
          supplierId: sup.id,
          originalRecommendedQty: 200,
          recommendedQty: 200,
          financialImpactAmount: 40_000,
          summary: "Order 200 OUT-PO-1",
          isLatest: true,
          calculatedAt: now,
          metadataJson: { unitCost: 200, leadTimeDays: 7, orderMultiple: 10, moqUnits: 50 },
        },
      }),
      prisma.recommendation.create({
        data: {
          organizationId: orgAId,
          type: "PURCHASE_ORDER",
          priorityScore: 70,
          priorityBand: "HIGH",
          confidenceStatus: "AVAILABLE",
          workflowStatus: "PROPOSED",
          lifecycleStatus: "NEW",
          skuId: skuCan.id,
          warehouseId: whMum.id,
          supplierId: sup.id,
          originalRecommendedQty: 100,
          recommendedQty: 100,
          financialImpactAmount: 12_000,
          summary: "Order 100 OUT-CAN-1",
          isLatest: true,
          calculatedAt: now,
          metadataJson: { unitCost: 120, leadTimeDays: 7 },
        },
      }),
      prisma.recommendation.create({
        data: {
          organizationId: orgAId,
          type: "PURCHASE_ORDER",
          priorityScore: 55,
          priorityBand: "MEDIUM",
          confidenceStatus: "AVAILABLE",
          workflowStatus: "PROPOSED",
          lifecycleStatus: "NEW",
          skuId: skuRej.id,
          warehouseId: whMum.id,
          supplierId: sup.id,
          originalRecommendedQty: 80,
          recommendedQty: 80,
          financialImpactAmount: 8_000,
          summary: "Order 80 OUT-REJ-1",
          isLatest: true,
          calculatedAt: now,
          metadataJson: { unitCost: 100 },
        },
      }),
      prisma.recommendation.create({
        data: {
          organizationId: orgAId,
          type: "INTER_WAREHOUSE_TRANSFER",
          priorityScore: 82,
          priorityBand: "CRITICAL",
          confidenceStatus: "AVAILABLE",
          workflowStatus: "PROPOSED",
          lifecycleStatus: "NEW",
          skuId: skuTr.id,
          warehouseId: whMum.id,
          sourceWarehouseId: whBlr.id,
          originalRecommendedQty: 60,
          recommendedQty: 60,
          financialImpactAmount: 9_000,
          summary: "Transfer 60 OUT-TR-1 BLR -> MUM",
          isLatest: true,
          calculatedAt: now,
          metadataJson: { maxSafeTransferQty: 80, transitDays: 2 },
        },
      }),
    ]);

    // 1. Rejection tracking
    await agentA
      .post(`/api/v1/purchase-planning/recommendations/${recRejected.id}/reject`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ note: "Seasonal line discontinued by merchandising" })
      .expect(201);

    // 2. Edit + Approve PO Recommendation -> verify originalRecommendedQty preserved AND approved != REALISED_IMPACT
    await agentA
      .patch(`/api/v1/purchase-planning/recommendations/${recPo.id}/edit`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ editedQty: 250, note: "Increase for festive spike" })
      .expect(200);

    await agentA
      .post(`/api/v1/purchase-planning/recommendations/${recPo.id}/approve`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ note: "Buyer approved 250" })
      .expect(201);

    const outAfterApprove = await agentA
      .get(`/api/v1/outcomes/${recPo.id}`)
      .expect(200);
    expect(outAfterApprove.body.originalRecommendedQty).toBe(200);
    expect(outAfterApprove.body.editedQty).toBe(250);
    expect(outAfterApprove.body.approvedQty).toBe(250);
    expect(outAfterApprove.body.impactStage).toBe("APPROVED_ACTION");
    expect(outAfterApprove.body.realisedImpactValue).toBeNull();

    // Create PO Draft -> inventory movements MUST remain 0
    const poDraft = await agentA
      .post(`/api/v1/purchase-planning/recommendations/${recPo.id}/create-po-draft`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ expectedDeliveryDate: "2026-12-12T00:00:00.000Z" })
      .expect(201);

    const movementsAfterDraft = await prisma.inventoryMovement.count({
      where: { organizationId: orgAId },
    });
    expect(movementsAfterDraft).toBe(0);

    const outAfterDraft = await agentA
      .get(`/api/v1/outcomes/${recPo.id}`)
      .expect(200);
    expect(outAfterDraft.body.impactStage).toBe("EXECUTED_ACTION");
    expect(outAfterDraft.body.draftQty).toBe(250);
    expect(outAfterDraft.body.realisedImpactValue).toBeNull();

    // Confirm PO + Partial Receipt 150 units 4 days late (2026-12-16 vs 2026-12-12)
    await agentA
      .post(`/api/v1/purchase-planning/purchase-orders/${poDraft.body.id}/confirm`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({})
      .expect(201);

    await agentA
      .post(`/api/v1/purchase-planning/purchase-orders/${poDraft.body.id}/receipt`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({
        receiptNumber: `GRN-${suffix}-1`,
        acceptedQty: 150,
        damagedQty: 0,
        receivedAt: "2026-12-16T10:00:00.000Z",
      })
      .expect(201);

    // Only receipt adds physical InventoryMovement(RECEIPT)
    const poMovements = await prisma.inventoryMovement.findMany({
      where: { organizationId: orgAId, skuId: skuPo.id },
    });
    expect(poMovements.length).toBe(1);
    expect(poMovements[0]!.movementType).toBe("RECEIPT");
    expect(poMovements[0]!.quantityDelta).toBe(150);

    const outAfterPartial = await agentA
      .get(`/api/v1/outcomes/${recPo.id}`)
      .expect(200);
    expect(outAfterPartial.body.confirmedQty).toBe(250);
    expect(outAfterPartial.body.receivedQty).toBe(150);
    expect(outAfterPartial.body.delayDays).toBe(4);
    expect(outAfterPartial.body.finalExecutionStatus).toBe("PARTIALLY_RECEIVED");
    expect(outAfterPartial.body.impactStage).toBe("REALISED_IMPACT");
    expect(outAfterPartial.body.realisedImpactValue).toBe(30_000); // 150 * 200

    // Save customer outcome verification notes
    const noted = await agentA
      .post(`/api/v1/outcomes/${recPo.id}/notes`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({
        customerNotes: "First partial shipment saved D2C weekend campaign.",
        customerEvidenceRef: "ERP-GRN-9921",
      })
      .expect(201);
    expect(noted.body.customerEvidenceRef).toBe("ERP-GRN-9921");

    // 3. Cancel PO workflow
    const poCanDraft = await agentA
      .post(`/api/v1/purchase-planning/recommendations/${recPoCancel.id}/create-po-draft`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({})
      .expect(201);
    await agentA
      .post(`/api/v1/purchase-planning/purchase-orders/${poCanDraft.body.id}/cancel`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ notes: "Supplier out of raw material" })
      .expect(201);
    const outCancelled = await agentA
      .get(`/api/v1/outcomes/${recPoCancel.id}`)
      .expect(200);
    expect(outCancelled.body.impactStage).toBe("UNVERIFIED_IMPACT");
    expect(outCancelled.body.finalExecutionStatus).toBe("PO_CANCELLED");

    // 4. Transfer Draft -> Dispatch (TRANSFER_OUT) -> Receipt with Discrepancy (TRANSFER_IN + DAMAGE)
    const trDraft = await agentA
      .post(`/api/v1/warehouse-intelligence/recommendations/${recTr.id}/create-draft`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({})
      .expect(201);

    await agentA
      .post(`/api/v1/warehouse-intelligence/transfers/${trDraft.body.id}/dispatch`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ shippedQty: 60 })
      .expect(201);

    await agentA
      .post(`/api/v1/warehouse-intelligence/transfers/${trDraft.body.id}/receipt`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({
        receivedQty: 50,
        damagedQty: 10,
        discrepancyReason: "10 cartons crushed in transit",
      })
      .expect(201);

    const trMovements = await prisma.inventoryMovement.findMany({
      where: { organizationId: orgAId, skuId: skuTr.id },
      orderBy: { createdAt: "asc" },
    });
    expect(trMovements.map((m) => [m.movementType, m.quantityDelta])).toEqual([
      ["TRANSFER_OUT", -60],
      ["TRANSFER_IN", 50],
      ["DAMAGE", 10],
    ]);

    const outTransfer = await agentA
      .get(`/api/v1/outcomes/${recTr.id}`)
      .expect(200);
    expect(outTransfer.body.receivedQty).toBe(50);
    expect(outTransfer.body.discrepancyQty).toBe(10);
    expect(outTransfer.body.impactStage).toBe("REALISED_IMPACT");
    expect(outTransfer.body.realisedImpactValue).toBe(7_500); // 50 * 150 only

    // Outcome summary funnel check
    const sumRes = await agentA.get("/api/v1/outcomes/summary").expect(200);
    expect(sumRes.body.totalTrackedCount).toBe(4);
    expect(sumRes.body.byImpactStage.REALISED_IMPACT).toBe(2);
    expect(sumRes.body.byImpactStage.UNVERIFIED_IMPACT).toBe(2);
    expect(sumRes.body.realisedImpactTotal).toBe(37_500);

    // Cross-tenant isolation check
    const orgBList = await agentB.get("/api/v1/outcomes").expect(200);
    expect(orgBList.body.total).toBe(0);
    await agentB.get(`/api/v1/outcomes/${recPo.id}`).expect(404);
  });
});
