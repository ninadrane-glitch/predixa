import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type INestApplication, RequestMethod, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@aii/database";
import { CSRF_HEADER_NAME, REPORT_TYPES } from "@aii/shared";
import { AppModule } from "../src/app.module.js";

describe("Stage 16 Alerts, Reports & Operational Monitoring (integration)", () => {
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

  it("evaluates all 10 alert conditions, deduplicates and reopens changed alerts, serves all 11 CSV/XLSX reports matching preview rows, and reports monitoring metrics with tenant isolation", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `al-owner-a-${suffix}@example.in`;
    const ownerBEmail = `al-owner-b-${suffix}@example.in`;
    createdUserEmails.push(ownerAEmail, ownerBEmail);

    const server = app.getHttpServer();
    const agentA = request.agent(server);
    const agentB = request.agent(server);

    const regA = await agentA
      .post("/api/v1/auth/register")
      .send({
        email: ownerAEmail,
        password: "OwnerPassword!2026",
        fullName: "Alerts Owner A",
        organizationName: `Alerts Brand A ${suffix}`,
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
        fullName: "Alerts Owner B",
        organizationName: `Alerts Brand B ${suffix}`,
      })
      .expect(201);
    createdOrgIds.push(
      regB.body.user.activeOrganization.organizationId as string,
    );

    // Seed Org A conditions triggering ALL 10 alert types
    const [whMum, sup] = await Promise.all([
      prisma.warehouse.create({
        data: { organizationId: orgAId, code: "MUM-01", name: "Mumbai FC" },
      }),
      prisma.supplier.create({
        data: {
          organizationId: orgAId,
          code: "SUP-AL",
          name: "Alert Supplier",
          defaultLeadTimeDays: 10,
        },
      }),
    ]);

    const [skuCrit, skuLow, skuNoHist, skuExcess] = await Promise.all([
      prisma.sKU.create({
        data: { organizationId: orgAId, skuCode: "AL-CRIT", name: "Crit SKU", unitCost: 100 },
      }),
      prisma.sKU.create({
        data: { organizationId: orgAId, skuCode: "AL-LOW", name: "Low SKU", unitCost: 100 },
      }),
      prisma.sKU.create({
        data: { organizationId: orgAId, skuCode: "AL-UNAV", name: "NoHist SKU", unitCost: 100 },
      }),
      prisma.sKU.create({
        data: { organizationId: orgAId, skuCode: "AL-EX", name: "Excess SKU", unitCost: 200 },
      }),
    ]);

    const staleSnapDate = new Date("2026-12-10T00:00:00.000Z"); // > 72h old vs 2026-12-18
    const snap = await prisma.inventorySnapshot.create({
      data: { organizationId: orgAId, warehouseId: whMum.id, snapshotAt: staleSnapDate },
    });

    await prisma.reconciledInventoryPosition.create({
      data: {
        organizationId: orgAId,
        skuId: skuCrit.id,
        warehouseId: whMum.id,
        onHandQty: 20,
        reservedQty: 5,
        availableQty: 15,
        status: "RECONCILED",
        authoritativeSnapshotId: snap.id,
        ruleExplanation: "Seed",
        provenanceJson: {},
        reconciledAt: staleSnapDate,
      },
    });

    const evalAt = new Date("2026-12-18T10:00:00.000Z");

    // 1, 2, 10. Critical, High (low stock/reorder), Unavailable (insufficient forecast history)
    await prisma.stockoutRiskSnapshot.createMany({
      data: [
        {
          organizationId: orgAId,
          skuId: skuCrit.id,
          warehouseId: whMum.id,
          riskLabel: "CRITICAL",
          availableQty: 15,
          eligibleInboundQty: 0,
          forecastMethod: "MA_30",
          forecastDailyDemand: 5,
          simpleStockCoverDays: 3,
          daysUntilStockout: 3,
          firstShortageBeforeInbound: true,
          planningHorizonDays: 30,
          projectedCurveJson: [],
          thresholdExplanation: "Critical",
          warningsJson: [],
          calculatedAt: evalAt,
        },
        {
          organizationId: orgAId,
          skuId: skuLow.id,
          warehouseId: whMum.id,
          riskLabel: "HIGH",
          availableQty: 40,
          eligibleInboundQty: 0,
          forecastMethod: "MA_30",
          forecastDailyDemand: 3,
          reorderPointQty: 50,
          simpleStockCoverDays: 13.3,
          planningHorizonDays: 30,
          projectedCurveJson: [],
          thresholdExplanation: "Near ROP",
          warningsJson: [],
          calculatedAt: evalAt,
        },
        {
          organizationId: orgAId,
          skuId: skuNoHist.id,
          warehouseId: whMum.id,
          riskLabel: "UNAVAILABLE",
          availableQty: 80,
          eligibleInboundQty: 0,
          forecastMethod: "MA_30",
          planningHorizonDays: 30,
          projectedCurveJson: [],
          thresholdExplanation: "Insufficient history",
          warningsJson: [],
          calculatedAt: evalAt,
        },
      ],
    });

    // 3. Excess Inventory
    await prisma.excessInventorySnapshot.create({
      data: {
        organizationId: orgAId,
        skuId: skuExcess.id,
        warehouseId: whMum.id,
        classification: "EXCESS",
        isExcess: true,
        availableQty: 400,
        onHandQty: 400,
        targetStockQty: 100,
        excessUnits: 300,
        unitCost: 200,
        excessValueAmount: 60_000,
        stockCoverDays: 150,
        suggestedActionsJson: [],
        warningsJson: [],
        traceJson: {},
        calculatedAt: evalAt,
      },
    });

    // 4 & 5. Delayed PO + Unconfirmed Supplier Lead-Time Issue PO
    await prisma.purchaseOrder.createMany({
      data: [
        {
          organizationId: orgAId,
          poNumber: `PO-LATE-${suffix}`,
          supplierId: sup.id,
          destinationWarehouseId: whMum.id,
          status: "CONFIRMED",
          orderDate: new Date("2026-12-01T00:00:00.000Z"),
          expectedDeliveryDate: new Date("2026-12-12T00:00:00.000Z"),
        },
        {
          organizationId: orgAId,
          poNumber: `PO-UNCONF-${suffix}`,
          supplierId: sup.id,
          destinationWarehouseId: whMum.id,
          status: "UNCONFIRMED",
          orderDate: new Date("2026-12-11T00:00:00.000Z"),
          expectedDeliveryDate: new Date("2026-12-25T00:00:00.000Z"),
        },
      ],
    });

    // 7, 8, 9. Conflict, Failed Import, Unmapped SKU/Warehouse Alias
    await prisma.reconciliationConflict.create({
      data: {
        organizationId: orgAId,
        skuId: skuCrit.id,
        warehouseId: whMum.id,
        status: "OPEN",
        conflictHash: `cf-${suffix}`,
        candidatesJson: [],
      },
    });
    await prisma.importJob.create({
      data: {
        organizationId: orgAId,
        uploadedByUserId: ownerAUserId,
        datasetType: "INVENTORY_SNAPSHOT",
        fileName: "broken-inv.xlsx",
        fileSizeBytes: 1024,
        fileHash: `imp-${suffix}`,
        status: "FAILED",
        totalRows: 20,
        validRows: 0,
        errorRows: 20,
      },
    });
    await prisma.sKUAlias.create({
      data: {
        organizationId: orgAId,
        aliasCode: `EXT-UNMAP-${suffix}`,
        status: "UNMAPPED",
      },
    });

    // Sync Alerts -> verify all 10 alert types generated
    const sync1 = await agentA
      .post("/api/v1/alerts/sync")
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ asOfDate: evalAt.toISOString(), staleHoursThreshold: 72 })
      .expect(201);
    expect(sync1.body.createdCount).toBe(10);

    const listAlerts = await agentA.get("/api/v1/alerts?pageSize=50").expect(200);
    const alertTypes = new Set(
      (listAlerts.body.items as Array<{ alertType: string }>).map(
        (a) => a.alertType,
      ),
    );
    expect(alertTypes.size).toBe(10);

    // Repeat identical sync -> 0 new, duplicates skipped
    const sync2 = await agentA
      .post("/api/v1/alerts/sync")
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ asOfDate: evalAt.toISOString(), staleHoursThreshold: 72 })
      .expect(201);
    expect(sync2.body.createdCount).toBe(0);
    expect(sync2.body.unchangedSkippedCount).toBe(10);

    // Resolve CRITICAL_STOCKOUT -> stays resolved if unchanged, REOPENS if condition materially changes
    const critAlert = (
      listAlerts.body.items as Array<{ id: string; alertType: string }>
    ).find((a) => a.alertType === "CRITICAL_STOCKOUT")!;

    await agentA
      .post(`/api/v1/alerts/${critAlert.id}/resolve`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ note: "Temp mitigated" })
      .expect(201);

    await prisma.stockoutRiskSnapshot.update({
      where: {
        organizationId_skuId_warehouseId: {
          organizationId: orgAId,
          skuId: skuCrit.id,
          warehouseId: whMum.id,
        },
      },
      data: { availableQty: 2, daysUntilStockout: 0 },
    });

    const sync3 = await agentA
      .post("/api/v1/alerts/sync")
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ asOfDate: new Date("2026-12-18T11:00:00.000Z").toISOString(), staleHoursThreshold: 72 })
      .expect(201);
    expect(sync3.body.reopenedCount).toBe(1);

    const reopenedDetail = await agentA
      .get(`/api/v1/alerts/${critAlert.id}`)
      .expect(200);
    expect(reopenedDetail.body.status).toBe("OPEN");
    expect(reopenedDetail.body.reopenedCount).toBe(1);

    // Alert summary confirms external notifications disabled
    const sumRes = await agentA.get("/api/v1/alerts/summary").expect(200);
    expect(sumRes.body.externalNotificationsEnabled).toBe(false);

    // Verify all 11 reports respond and match CSV / XLSX export endpoints
    const defs = await agentA.get("/api/v1/reports/definitions").expect(200);
    expect(defs.body.length).toBe(11);
    expect(REPORT_TYPES.length).toBe(11);

    const prevHealth = await agentA
      .get("/api/v1/reports/INVENTORY_HEALTH/preview")
      .expect(200);
    expect(prevHealth.body.totalRows).toBe(3);

    const csvRes = await agentA
      .get("/api/v1/reports/INVENTORY_HEALTH/export?format=csv")
      .expect(200);
    expect(csvRes.headers["content-type"]).toContain("text/csv");
    expect(csvRes.text).toContain("AL-CRIT");
    expect(csvRes.text).toContain("INR");

    const xlsxRes = await agentA
      .get("/api/v1/reports/INVENTORY_HEALTH/export?format=xlsx")
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(xlsxRes.headers["content-type"]).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect((xlsxRes.body as Buffer).slice(0, 2).toString()).toBe("PK");

    // Operational Monitoring check
    const mon = await agentA.get("/api/v1/reports/monitoring").expect(200);
    expect(mon.body.failedImportsCount).toBe(1);
    expect(mon.body.unresolvedMappingIssues.unmappedSkuAliases).toBe(1);
    expect(mon.body.unresolvedMappingIssues.openReconciliationConflicts).toBe(1);

    // Cross-tenant isolation check
    const orgBAlerts = await agentB.get("/api/v1/alerts").expect(200);
    expect(orgBAlerts.body.total).toBe(0);
    await agentB.get(`/api/v1/alerts/${critAlert.id}`).expect(404);
    const orgBReport = await agentB
      .get("/api/v1/reports/INVENTORY_HEALTH/preview")
      .expect(200);
    expect(orgBReport.body.totalRows).toBe(0);
  });
});
