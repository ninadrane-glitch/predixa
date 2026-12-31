import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type INestApplication, RequestMethod, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import ExcelJS from "exceljs";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@aii/database";
import { AppModule } from "../src/app.module.js";

async function buildMultiSheetInventoryXlsx(skuCode: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const cover = wb.addWorksheet("Summary");
  cover.addRow(["Report", "Note"]);
  cover.addRow(["Monthly Stock", "Switch to StockSheet"]);

  const stock = wb.addWorksheet("StockSheet");
  stock.addRow([
    "Item SKU",
    "WH Code",
    "Qty",
    "Reserved Qty",
    "In Transit Qty",
    "Unit Cost",
  ]);
  // Valid row with blank unitCost (preserves null cost + warning, never 0)
  stock.addRow([skuCode, "BLR-01", 80, 10, 25, null]);
  // Invalid unknown SKU row
  stock.addRow(["UNKNOWN-SKU-999", "BLR-01", 15, 0, 0, "120.00"]);
  // Invalid negative qty row
  stock.addRow([skuCode, "MUM-01", -5, 0, 0, "150.00"]);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("Data Imports workflow, idempotency, source isolation, and tenant isolation (integration)", () => {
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

  it("imports multi-sheet XLSX & CSVs across report types, preserves failed rows, enforces idempotency & source isolation, and isolates tenants", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `imp-owner-a-${suffix}@example.in`;
    const ownerBEmail = `imp-owner-b-${suffix}@example.in`;
    const viewerAEmail = `imp-viewer-a-${suffix}@example.in`;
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
        organizationName: `Import Brand A ${suffix}`,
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
        organizationName: `Import Brand B ${suffix}`,
      })
      .expect(201);
    const orgBId = regB.body.user.activeOrganization.organizationId as string;
    createdOrgIds.push(orgBId);

    // Seed master data in Org A (SKU, Warehouses, Supplier)
    const skuCode = `SERUM-${suffix.toUpperCase()}`;
    await agentA
      .post("/api/v1/skus")
      .set("x-csrf-token", csrfA)
      .send({ skuCode, name: "Vitamin C Serum 30ml" })
      .expect(201);
    await agentA
      .post("/api/v1/warehouses")
      .set("x-csrf-token", csrfA)
      .send({ code: "BLR-01", name: "Bengaluru FC" })
      .expect(201);
    await agentA
      .post("/api/v1/warehouses")
      .set("x-csrf-token", csrfA)
      .send({ code: "MUM-01", name: "Mumbai FC" })
      .expect(201);
    await agentA
      .post("/api/v1/suppliers")
      .set("x-csrf-token", csrfA)
      .send({ code: "SUP-01", name: "Aroma Formulations" })
      .expect(201);

    // 1. Upload malformed file rejected cleanly
    await agentA
      .post("/api/v1/imports/upload")
      .set("x-csrf-token", csrfA)
      .attach("file", Buffer.from("not an exe"), "bad.exe")
      .expect(400);

    // 2. Upload multi-sheet XLSX inventory report from Amazon FBA
    const xlsxBuffer = await buildMultiSheetInventoryXlsx(skuCode);
    const uploadRes = await agentA
      .post("/api/v1/imports/upload")
      .set("x-csrf-token", csrfA)
      .field("datasetType", "INVENTORY_SNAPSHOT")
      .field("sourceSystemType", "AMAZON_IN")
      .field("sourceSystemName", "Amazon FBA India")
      .attach("file", xlsxBuffer, "amazon-stock.xlsx")
      .expect(201);

    const jobId = uploadRes.body.importJob.id as string;
    expect(uploadRes.body.sheets).toEqual(["Summary", "StockSheet"]);
    // The sheet holding the data is picked, not simply the first one
    expect(uploadRes.body.selectedSheet).toBe("StockSheet");

    // 3. Analyze StockSheet -> detects ambiguous "Qty" header
    const analyzeRes = await agentA
      .post(`/api/v1/imports/${jobId}/analyze`)
      .set("x-csrf-token", csrfA)
      .send({ datasetType: "INVENTORY_SNAPSHOT", sheetName: "StockSheet" })
      .expect(201);

    expect(analyzeRes.body.selectedSheet).toBe("StockSheet");
    expect(analyzeRes.body.requiresAmbiguousConfirmation).toBe(true);
    expect(analyzeRes.body.importJob.totalRows).toBe(3);

    const resolvedMap: Record<string, string> = {
      "Item SKU": "skuCode",
      "WH Code": "warehouseCode",
      Qty: "onHandQty",
      "Reserved Qty": "reservedQty",
      "In Transit Qty": "inTransitQty",
      "Unit Cost": "unitCost",
    };

    const fixedSnapshotAt = "2026-12-17T06:00:00.000Z";

    // 4. Dry-run validate
    const valRes = await agentA
      .post(`/api/v1/imports/${jobId}/validate`)
      .set("x-csrf-token", csrfA)
      .send({
        datasetType: "INVENTORY_SNAPSHOT",
        sheetName: "StockSheet",
        sourceSystemType: "AMAZON_IN",
        sourceSystemName: "Amazon FBA India",
        snapshotAt: fixedSnapshotAt,
        columnMap: resolvedMap,
      })
      .expect(201);

    expect(valRes.body.validRows).toBe(1);
    expect(valRes.body.errorRows).toBe(2);
    expect(valRes.body.warningRows).toBe(1);
    expect(valRes.body.unmappedSkuRows).toBe(1);

    // 5. Confirm blocked without ambiguous confirmation
    await agentA
      .post(`/api/v1/imports/${jobId}/confirm`)
      .set("x-csrf-token", csrfA)
      .send({
        datasetType: "INVENTORY_SNAPSHOT",
        sheetName: "StockSheet",
        sourceSystemType: "AMAZON_IN",
        sourceSystemName: "Amazon FBA India",
        snapshotAt: fixedSnapshotAt,
        columnMap: resolvedMap,
        confirmAmbiguousMappings: false,
        processSync: true,
      })
      .expect(400);

    // 6. Confirm with ambiguous confirmation & save mapping preset
    const confirmRes = await agentA
      .post(`/api/v1/imports/${jobId}/confirm`)
      .set("x-csrf-token", csrfA)
      .send({
        datasetType: "INVENTORY_SNAPSHOT",
        sheetName: "StockSheet",
        sourceSystemType: "AMAZON_IN",
        sourceSystemName: "Amazon FBA India",
        snapshotAt: fixedSnapshotAt,
        columnMap: resolvedMap,
        confirmAmbiguousMappings: true,
        saveMappingName: "Amazon Stock Template",
        saveMappingAsDefault: true,
        processSync: true,
      })
      .expect(201);

    expect(confirmRes.body.status).toBe("COMPLETED_WITH_ERRORS");
    // The unknown SKU is created from the stock file, so only the negative quantity is rejected
    expect(confirmRes.body.validRows).toBe(2);
    expect(confirmRes.body.errorRows).toBe(1);
    expect(confirmRes.body.warningRows).toBe(1);
    expect(confirmRes.body.createdSnapshotsCount).toBe(1);

    // Verify failed-rows CSV download preserves invalid rows
    const csvDownload = await agentA
      .get(`/api/v1/imports/${jobId}/failed-rows.csv`)
      .expect(200);
    expect(csvDownload.text).toContain("MUM-01");
    expect(csvDownload.text).toContain("INVALID_NUMBER");
    const createdSku = await prisma.sKU.findFirst({
      where: { organizationId: orgAId, skuCode: "UNKNOWN-SKU-999" },
    });
    expect(createdSku?.sourceRef).toBe("auto:amazon-stock.xlsx");

    // 7. Repeat-upload idempotency: re-uploading exact same Amazon snapshot must NOT duplicate snapshot
    const reuploadRes = await agentA
      .post("/api/v1/imports/upload")
      .set("x-csrf-token", csrfA)
      .field("datasetType", "INVENTORY_SNAPSHOT")
      .field("sourceSystemType", "AMAZON_IN")
      .field("sourceSystemName", "Amazon FBA India")
      .field("sheetName", "StockSheet")
      .attach("file", xlsxBuffer, "amazon-stock.xlsx")
      .expect(201);
    expect(reuploadRes.body.duplicateFileWarning?.existingJobId).toBe(jobId);

    const reconfirmRes = await agentA
      .post(`/api/v1/imports/${reuploadRes.body.importJob.id}/confirm`)
      .set("x-csrf-token", csrfA)
      .send({
        datasetType: "INVENTORY_SNAPSHOT",
        sheetName: "StockSheet",
        sourceSystemType: "AMAZON_IN",
        sourceSystemName: "Amazon FBA India",
        snapshotAt: fixedSnapshotAt,
        columnMap: resolvedMap,
        confirmAmbiguousMappings: true,
        processSync: true,
      })
      .expect(201);
    expect(reconfirmRes.body.createdSnapshotsCount).toBe(0);
    expect(reconfirmRes.body.duplicateRows).toBeGreaterThanOrEqual(1);

    // 8. Source isolation: uploading Unicommerce snapshot at the SAME warehouse creates an isolated snapshot
    const uniCsv = Buffer.from(
      `SKU Code,Warehouse Code,On Hand Qty\n${skuCode},BLR-01,95\n`,
      "utf8",
    );
    const uniUp = await agentA
      .post("/api/v1/imports/upload")
      .set("x-csrf-token", csrfA)
      .field("datasetType", "INVENTORY_SNAPSHOT")
      .field("sourceSystemType", "UNICOMMERCE")
      .field("sourceSystemName", "Unicommerce WMS")
      .attach("file", uniCsv, "unicommerce-stock.csv")
      .expect(201);
    const uniConf = await agentA
      .post(`/api/v1/imports/${uniUp.body.importJob.id}/confirm`)
      .set("x-csrf-token", csrfA)
      .send({
        datasetType: "INVENTORY_SNAPSHOT",
        sourceSystemType: "UNICOMMERCE",
        sourceSystemName: "Unicommerce WMS",
        snapshotAt: fixedSnapshotAt,
        columnMap: {
          "SKU Code": "skuCode",
          "Warehouse Code": "warehouseCode",
          "On Hand Qty": "onHandQty",
        },
        processSync: true,
      })
      .expect(201);
    expect(uniConf.body.createdSnapshotsCount).toBe(1);

    const snapshots = await prisma.inventorySnapshot.findMany({
      where: { organizationId: orgAId },
      include: { sourceSystem: true, items: true },
    });
    expect(snapshots).toHaveLength(2);
    expect(new Set(snapshots.map((s) => s.sourceSystem?.type))).toEqual(
      new Set(["AMAZON_IN", "UNICOMMERCE"]),
    );

    // 9. Historical sales CSV + idempotency on repeat upload
    const salesCsv = Buffer.from(
      `SKU Code,Warehouse Code,Sales Date,Units Sold,Channel\n${skuCode},BLR-01,15/12/2026,12,SHOPIFY\n${skuCode},BLR-01,bad-date,5,SHOPIFY\n`,
      "utf8",
    );
    const salesUp = await agentA
      .post("/api/v1/imports/upload")
      .set("x-csrf-token", csrfA)
      .field("datasetType", "SALES_HISTORY")
      .attach("file", salesCsv, "sales.csv")
      .expect(201);
    const salesConf = await agentA
      .post(`/api/v1/imports/${salesUp.body.importJob.id}/confirm`)
      .set("x-csrf-token", csrfA)
      .send({
        datasetType: "SALES_HISTORY",
        columnMap: {
          "SKU Code": "skuCode",
          "Warehouse Code": "warehouseCode",
          "Sales Date": "salesDate",
          "Units Sold": "unitsSold",
          Channel: "channel",
        },
        processSync: true,
      })
      .expect(201);
    expect(salesConf.body.validRows).toBe(1);
    expect(salesConf.body.errorRows).toBe(1);

    // Repeat sales CSV -> the newer file replaces the earlier row instead of doubling volume
    const salesRepeatUp = await agentA
      .post("/api/v1/imports/upload")
      .set("x-csrf-token", csrfA)
      .field("datasetType", "SALES_HISTORY")
      .attach("file", salesCsv, "sales-repeat.csv")
      .expect(201);
    const salesRepeatConf = await agentA
      .post(`/api/v1/imports/${salesRepeatUp.body.importJob.id}/confirm`)
      .set("x-csrf-token", csrfA)
      .send({
        datasetType: "SALES_HISTORY",
        columnMap: {
          "SKU Code": "skuCode",
          "Warehouse Code": "warehouseCode",
          "Sales Date": "salesDate",
          "Units Sold": "unitsSold",
          Channel: "channel",
        },
        processSync: true,
      })
      .expect(201);
    expect(salesRepeatConf.body.validRows).toBe(1);
    expect(await prisma.salesDaily.count({ where: { organizationId: orgAId } })).toBe(1);

    // 10. Tenant isolation & RBAC checks
    const orgBList = await agentB.get("/api/v1/imports").expect(200);
    expect(orgBList.body.items).toHaveLength(0);

    const orgBToken = orgBList.headers["x-request-id"];
    void orgBToken;

    await agentB.get(`/api/v1/imports/${jobId}`).expect(404);
    await agentB.get(`/api/v1/imports/${jobId}/issues`).expect(404);
    await agentB.get(`/api/v1/imports/${jobId}/failed-rows.csv`).expect(404);

    // Viewer role in Org A cannot upload, can read history & failed rows CSV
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
      .post("/api/v1/imports/upload")
      .set("x-csrf-token", vReg.body.csrfToken)
      .attach("file", uniCsv, "blocked.csv")
      .expect(403);

    const viewerList = await viewerAgent.get("/api/v1/imports").expect(200);
    expect(viewerList.body.items.length).toBeGreaterThanOrEqual(1);
    await viewerAgent.get(`/api/v1/imports/${jobId}/failed-rows.csv`).expect(200);
  });
});
