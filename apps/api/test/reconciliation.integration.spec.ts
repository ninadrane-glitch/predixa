import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type INestApplication, RequestMethod, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@aii/database";
import { AppModule } from "../src/app.module.js";

describe("Data Reconciliation, Aliases, Source Rules, Conflicts & Tenant Isolation (integration)", () => {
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

  it("handles multiple SKU/warehouse aliases, candidate confirmation gate, raw preservation, reprocessing, conflicts, and cross-tenant isolation", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `rec-owner-a-${suffix}@example.in`;
    const ownerBEmail = `rec-owner-b-${suffix}@example.in`;
    const viewerAEmail = `rec-viewer-a-${suffix}@example.in`;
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
        organizationName: `Recon Brand A ${suffix}`,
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
        organizationName: `Recon Brand B ${suffix}`,
      })
      .expect(201);
    createdOrgIds.push(regB.body.user.activeOrganization.organizationId as string);

    // 1. Seed canonical SKU & Warehouse in Org A
    const skuRes = await agentA
      .post("/api/v1/skus")
      .set("x-csrf-token", csrfA)
      .send({ skuCode: `SERUM-${suffix.toUpperCase()}`, name: "Vitamin C Glow Serum 30ml" })
      .expect(201);
    const skuId = skuRes.body.id as string;

    const whRes = await agentA
      .post("/api/v1/warehouses")
      .set("x-csrf-token", csrfA)
      .send({ code: "BLR-01", name: "Bengaluru Central Hub" })
      .expect(201);
    const whId = whRes.body.id as string;

    // 2. Register two source systems: UNICOMMERCE and AMAZON_IN
    const srcUniRes = await agentA
      .post("/api/v1/reconciliation/sources")
      .set("x-csrf-token", csrfA)
      .send({ code: "UNICOMMERCE", name: "Unicommerce WMS", type: "UNICOMMERCE" })
      .expect(201);
    const srcAmzRes = await agentA
      .post("/api/v1/reconciliation/sources")
      .set("x-csrf-token", csrfA)
      .send({ code: "AMAZON_IN", name: "Amazon FBA India", type: "AMAZON_IN" })
      .expect(201);

    await agentA
      .post("/api/v1/suppliers")
      .set("x-csrf-token", csrfA)
      .send({ code: "SUP-01", name: "Aroma Formulations" })
      .expect(201);

    // 3. Upload a Unicommerce PO file containing unmapped alias "UNI-GLOW-30" & unmapped WH "BLR_RACK_1".
    // Stock and sales files create missing masters; a PO file never does, so it must wait for a person.
    const uniPoCsv = Buffer.from(
      "PO Number,Supplier Code,PO Status,Order Date,Item SKU,SKU Name,WH Code,Warehouse Name,Ordered Qty\n" +
        "PO-UNI-1,SUP-01,UNCONFIRMED,2026-12-16,UNI-GLOW-30,Vitamin C Glow Serum 30ml,BLR_RACK_1,Bengaluru Hub North,100\n",
      "utf8",
    );
    const uniUpload = await agentA
      .post("/api/v1/imports/upload")
      .set("x-csrf-token", csrfA)
      .field("datasetType", "PURCHASE_ORDERS")
      .field("sourceSystemType", "UNICOMMERCE")
      .field("sourceSystemName", "UNICOMMERCE")
      .attach("file", uniPoCsv, "unicommerce-po.csv")
      .expect(201);
    const uniJobId = uniUpload.body.importJob.id as string;

    const uniConfirm = await agentA
      .post(`/api/v1/imports/${uniJobId}/confirm`)
      .set("x-csrf-token", csrfA)
      .send({
        datasetType: "PURCHASE_ORDERS",
        sourceSystemType: "UNICOMMERCE",
        sourceSystemName: "UNICOMMERCE",
        columnMap: {
          "PO Number": "poNumber",
          "Supplier Code": "supplierCode",
          "PO Status": "status",
          "Order Date": "orderDate",
          "Item SKU": "skuCode",
          "WH Code": "destinationWarehouseCode",
          "Ordered Qty": "orderedQty",
        },
        processSync: true,
      })
      .expect(201);

    // Initially failed due to unmapped external codes; raw records MUST be preserved and similar name NEVER auto-merged
    expect(uniConfirm.body.validRows).toBe(0);
    expect(uniConfirm.body.errorRows).toBe(1);

    const rawRes = await agentA.get("/api/v1/reconciliation/raw-records").expect(200);
    expect(rawRes.body.items).toHaveLength(1);
    expect(rawRes.body.items[0].externalSkuCode).toBe("UNI-GLOW-30");
    expect(rawRes.body.items[0].externalWarehouseName).toBe("Bengaluru Hub North");

    // Similar name surfaced strictly as PENDING_CONFIRMATION candidate (never CONFIRMED)
    const skuAliasList = await agentA.get("/api/v1/reconciliation/sku-aliases").expect(200);
    const uniCandidate = skuAliasList.body.items.find(
      (a: { externalCode: string }) => a.externalCode === "UNI-GLOW-30",
    );
    expect(uniCandidate.status).toBe("PENDING_CONFIRMATION");
    expect(uniCandidate.mappingMethod).toBe("NAME_CANDIDATE");

    // Confirm SKU alias and Warehouse alias explicitly
    await agentA
      .patch(`/api/v1/reconciliation/sku-aliases/${uniCandidate.id}`)
      .set("x-csrf-token", csrfA)
      .send({ skuId, status: "CONFIRMED" })
      .expect(200);

    const whAliasList = await agentA.get("/api/v1/reconciliation/warehouse-aliases").expect(200);
    const whCandidate = whAliasList.body.items.find(
      (w: { externalCode: string }) => w.externalCode === "BLR_RACK_1",
    );
    expect(whCandidate.externalName).toBe("Bengaluru Hub North");
    await agentA
      .patch(`/api/v1/reconciliation/warehouse-aliases/${whCandidate.id}`)
      .set("x-csrf-token", csrfA)
      .send({ warehouseId: whId, status: "CONFIRMED" })
      .expect(200);

    // Register a SECOND alias for Amazon on the exact same internal SKU & warehouse
    await agentA
      .post("/api/v1/reconciliation/sku-aliases")
      .set("x-csrf-token", csrfA)
      .send({
        skuId,
        sourceSystemId: srcAmzRes.body.id,
        externalCode: "AMZ-B09GLOW",
        externalName: "Glow C Serum 30ml Amazon",
        status: "CONFIRMED",
      })
      .expect(201);
    await agentA
      .post("/api/v1/reconciliation/warehouse-aliases")
      .set("x-csrf-token", csrfA)
      .send({
        warehouseId: whId,
        sourceSystemId: srcAmzRes.body.id,
        externalCode: "BLR-FC-ALT",
        externalName: "Amazon Bengaluru FC",
        status: "CONFIRMED",
      })
      .expect(201);

    // 4. Reprocess Unicommerce import cleanly -> row recovers without destroying RawImportRecord
    const reproRes = await agentA
      .post(`/api/v1/reconciliation/reprocess-import/${uniJobId}`)
      .set("x-csrf-token", csrfA)
      .send({})
      .expect(201);
    expect(reproRes.body.validRows).toBe(1);
    expect(reproRes.body.errorRows).toBe(0);
    const recoveredLines = await prisma.purchaseOrderItem.findMany({
      where: { organizationId: orgAId, purchaseOrder: { poNumber: "PO-UNI-1" } },
    });
    expect(recoveredLines).toHaveLength(1);
    expect(recoveredLines[0]!.skuId).toBe(skuId);
    expect(recoveredLines[0]!.orderedQty).toBe(100);
    expect(
      await prisma.rawImportRecord.count({ where: { importJobId: uniJobId } }),
    ).toBe(1);
    // The recovered order reaches every page without another button press
    expect(
      await prisma.workflowRun.count({
        where: { organizationId: orgAId, trigger: "IMPORT_COMPLETED", status: "COMPLETED" },
      }),
    ).toBe(1);

    // A file with one good and one rejected line: the retry adds the rejected
    // line and leaves the good one as later work changed it.
    const mixedCsv = Buffer.from(
      "PO Number,Supplier Code,PO Status,Order Date,Item SKU,WH Code,Ordered Qty\n" +
        "PO-UNI-2,SUP-01,UNCONFIRMED,2026-12-16,UNI-GLOW-30,BLR_RACK_1,40\n" +
        "PO-UNI-2,SUP-01,UNCONFIRMED,2026-12-16,UNI-MASK-50,BLR_RACK_1,60\n",
      "utf8",
    );
    const mixedUp = await agentA
      .post("/api/v1/imports/upload")
      .set("x-csrf-token", csrfA)
      .field("datasetType", "PURCHASE_ORDERS")
      .field("sourceSystemType", "UNICOMMERCE")
      .field("sourceSystemName", "UNICOMMERCE")
      .attach("file", mixedCsv, "unicommerce-po-2.csv")
      .expect(201);
    const mixedJobId = mixedUp.body.importJob.id as string;
    const mixedConfirm = await agentA
      .post(`/api/v1/imports/${mixedJobId}/confirm`)
      .set("x-csrf-token", csrfA)
      .send({
        datasetType: "PURCHASE_ORDERS",
        sourceSystemType: "UNICOMMERCE",
        sourceSystemName: "UNICOMMERCE",
        columnMap: {
          "PO Number": "poNumber",
          "Supplier Code": "supplierCode",
          "PO Status": "status",
          "Order Date": "orderDate",
          "Item SKU": "skuCode",
          "WH Code": "destinationWarehouseCode",
          "Ordered Qty": "orderedQty",
        },
        processSync: true,
      })
      .expect(201);
    expect(mixedConfirm.body.validRows).toBe(1);
    expect(mixedConfirm.body.errorRows).toBe(1);

    await prisma.purchaseOrder.updateMany({
      where: { organizationId: orgAId, poNumber: "PO-UNI-2" },
      data: { status: "PARTIALLY_RECEIVED" },
    });
    await prisma.purchaseOrderItem.updateMany({
      where: { organizationId: orgAId, purchaseOrder: { poNumber: "PO-UNI-2" } },
      data: { receivedQty: 15 },
    });
    const maskSku = await agentA
      .post("/api/v1/skus")
      .set("x-csrf-token", csrfA)
      .send({ skuCode: "UNI-MASK-50", name: "Clay Mask 50g" })
      .expect(201);
    const mixedRetry = await agentA
      .post(`/api/v1/reconciliation/reprocess-import/${mixedJobId}`)
      .set("x-csrf-token", csrfA)
      .send({})
      .expect(201);
    expect(mixedRetry.body.errorRows).toBe(0);
    const mixedPo = await prisma.purchaseOrder.findFirstOrThrow({
      where: { organizationId: orgAId, poNumber: "PO-UNI-2" },
      include: { items: true },
    });
    expect(mixedPo.status).toBe("PARTIALLY_RECEIVED");
    expect(mixedPo.items).toHaveLength(2);
    expect(mixedPo.items.find((i) => i.skuId === skuId)!.receivedQty).toBe(15);
    expect(mixedPo.items.find((i) => i.skuId === maskSku.body.id)!.orderedQty).toBe(60);

    // A stock file using the confirmed codes lands on the confirmed SKU and warehouse,
    // and does not create a second SKU or warehouse for them.
    const uniCsv = Buffer.from(
      "Item SKU,SKU Name,WH Code,Warehouse Name,On Hand Qty,Reserved Qty\n" +
        "UNI-GLOW-30,Vitamin C Glow Serum 30ml,BLR_RACK_1,Bengaluru Hub North,100,10\n",
      "utf8",
    );
    const uniStock = await agentA
      .post("/api/v1/imports/upload")
      .set("x-csrf-token", csrfA)
      .field("datasetType", "INVENTORY_SNAPSHOT")
      .field("sourceSystemType", "UNICOMMERCE")
      .field("sourceSystemName", "UNICOMMERCE")
      .attach("file", uniCsv, "unicommerce-stock.csv")
      .expect(201);
    const uniStockConfirm = await agentA
      .post(`/api/v1/imports/${uniStock.body.importJob.id}/confirm`)
      .set("x-csrf-token", csrfA)
      .send({
        datasetType: "INVENTORY_SNAPSHOT",
        sourceSystemType: "UNICOMMERCE",
        sourceSystemName: "UNICOMMERCE",
        snapshotAt: "2026-12-17T08:00:00.000Z",
        columnMap: {
          "Item SKU": "skuCode",
          "WH Code": "warehouseCode",
          "On Hand Qty": "onHandQty",
          "Reserved Qty": "reservedQty",
        },
        processSync: true,
      })
      .expect(201);
    expect(uniStockConfirm.body.validRows).toBe(1);
    expect(await prisma.sKU.count({ where: { organizationId: orgAId } })).toBe(2); // the serum and the mask
    expect(await prisma.warehouse.count({ where: { organizationId: orgAId } })).toBe(1);

    // 5. Upload conflicting overlapping Amazon snapshot (72 available vs Unicommerce 90 available)
    const amzCsv = Buffer.from(
      "Item SKU,WH Code,Available Qty\nAMZ-B09GLOW,BLR-FC-ALT,72\n",
      "utf8",
    );
    const amzUp = await agentA
      .post("/api/v1/imports/upload")
      .set("x-csrf-token", csrfA)
      .field("datasetType", "INVENTORY_SNAPSHOT")
      .field("sourceSystemType", "AMAZON_IN")
      .field("sourceSystemName", "AMAZON_IN")
      .attach("file", amzCsv, "amazon-stock.csv")
      .expect(201);
    await agentA
      .post(`/api/v1/imports/${amzUp.body.importJob.id}/confirm`)
      .set("x-csrf-token", csrfA)
      .send({
        datasetType: "INVENTORY_SNAPSHOT",
        sourceSystemType: "AMAZON_IN",
        sourceSystemName: "AMAZON_IN",
        snapshotAt: "2026-12-17T07:30:00.000Z",
        columnMap: {
          "Item SKU": "skuCode",
          "WH Code": "warehouseCode",
          "Available Qty": "availableQty",
        },
        processSync: true,
      })
      .expect(201);

    // Run reconciliation BEFORE setting priority rule -> MUST hold as CONFLICT_UNRESOLVED (never sum 90+72!)
    const run1 = await agentA
      .post("/api/v1/reconciliation/run")
      .set("x-csrf-token", csrfA)
      .send({ triggerType: "MANUAL" })
      .expect(201);
    expect(run1.body.openConflictCount).toBe(1);

    const pos1 = await agentA.get("/api/v1/reconciliation/positions").expect(200);
    expect(pos1.body.items[0].status).toBe("CONFLICT_UNRESOLVED");
    expect(pos1.body.items[0].availableQty).toBeNull();

    const confRes = await agentA.get("/api/v1/reconciliation/conflicts").expect(200);
    const conflict = confRes.body.items[0];
    expect(conflict.status).toBe("OPEN");
    expect(conflict.candidates).toHaveLength(2);

    // Manually resolve conflict choosing Unicommerce (90)
    const uniCand = conflict.candidates.find(
      (c: { sourceSystemCode: string }) => c.sourceSystemCode === "UNICOMMERCE",
    );
    await agentA
      .post(`/api/v1/reconciliation/conflicts/${conflict.id}/resolve`)
      .set("x-csrf-token", csrfA)
      .send({
        action: "SELECT_SOURCE",
        selectedSnapshotId: uniCand.snapshotId,
        selectedSourceSystemId: uniCand.sourceSystemId,
        reason: "Physical rack count matches Unicommerce WMS",
      })
      .expect(201);

    const pos2 = await agentA.get("/api/v1/reconciliation/positions").expect(200);
    expect(pos2.body.items[0].status).toBe("MANUALLY_RESOLVED");
    expect(pos2.body.items[0].availableQty).toBe(90);

    // Configure SourceOwnershipRules -> Unicommerce primary (#10) over Amazon (#50)
    await agentA
      .put("/api/v1/reconciliation/source-rules")
      .set("x-csrf-token", csrfA)
      .send({
        sourceSystemId: srcUniRes.body.id,
        warehouseId: whId,
        datasetType: "INVENTORY_SNAPSHOT",
        priority: 10,
        isPrimary: true,
        reportGranularity: "FULL_SNAPSHOT",
        quantityFieldMeaning: "STANDARD_BUCKETS",
        snapshotTimezone: "Asia/Kolkata",
        dateInterpretation: "EXACT_TIMESTAMP",
        includesReservedQty: true,
        includesBlockedQty: true,
        includesDamagedQty: false,
        includesInTransitQty: false,
        poolRelationship: "OVERLAPPING_POOL",
        autoResolveConflicts: true,
      })
      .expect(200);

    // New Amazon upload at newer time (65) invalidates old conflictHash and resolves via configured rule!
    const amzCsv2 = Buffer.from(
      "Item SKU,WH Code,Available Qty\nAMZ-B09GLOW,BLR-FC-ALT,65\n",
      "utf8",
    );
    const amzUp2 = await agentA
      .post("/api/v1/imports/upload")
      .set("x-csrf-token", csrfA)
      .field("datasetType", "INVENTORY_SNAPSHOT")
      .field("sourceSystemType", "AMAZON_IN")
      .field("sourceSystemName", "AMAZON_IN")
      .attach("file", amzCsv2, "amazon-stock-2.csv")
      .expect(201);
    await agentA
      .post(`/api/v1/imports/${amzUp2.body.importJob.id}/confirm`)
      .set("x-csrf-token", csrfA)
      .send({
        datasetType: "INVENTORY_SNAPSHOT",
        sourceSystemType: "AMAZON_IN",
        sourceSystemName: "AMAZON_IN",
        snapshotAt: "2026-12-17T09:00:00.000Z",
        columnMap: {
          "Item SKU": "skuCode",
          "WH Code": "warehouseCode",
          "Available Qty": "availableQty",
        },
        processSync: true,
      })
      .expect(201);

    const run2 = await agentA
      .post("/api/v1/reconciliation/run")
      .set("x-csrf-token", csrfA)
      .send({})
      .expect(201);
    expect(run2.body.ruleResolvedCount).toBe(1);

    const pos3 = await agentA.get("/api/v1/reconciliation/positions").expect(200);
    expect(pos3.body.items[0].status).toBe("RULE_RESOLVED_CONFLICT");
    expect(pos3.body.items[0].availableQty).toBe(90);
    expect(pos3.body.items[0].ruleExplanation).toContain("UNICOMMERCE");

    // 6. Tenant isolation & RBAC checks
    const orgBPositions = await agentB.get("/api/v1/reconciliation/positions").expect(200);
    expect(orgBPositions.body.items).toHaveLength(0);

    await agentB
      .patch(`/api/v1/reconciliation/sku-aliases/${uniCandidate.id}`)
      .set("x-csrf-token", regB.body.csrfToken)
      .send({ status: "REJECTED" })
      .expect(404);

    await agentB
      .post(`/api/v1/reconciliation/conflicts/${conflict.id}/resolve`)
      .set("x-csrf-token", regB.body.csrfToken)
      .send({ action: "DISMISS", reason: "Cross tenant attempt" })
      .expect(404);

    // Invite Viewer in Org A -> 403 on write, 200 on read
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
      .post("/api/v1/reconciliation/run")
      .set("x-csrf-token", vReg.body.csrfToken)
      .send({})
      .expect(403);
    await viewerAgent.get("/api/v1/reconciliation/positions").expect(200);
  });
});
