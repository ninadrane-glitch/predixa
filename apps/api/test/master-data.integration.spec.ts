import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type INestApplication, RequestMethod, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@aii/database";
import { AppModule } from "../src/app.module.js";

describe("Onboarding & Master Data CRUD + cross-tenant isolation (integration)", () => {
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

  it("completes onboarding, performs full master data CRUD, and isolates across organizations", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `md-owner-a-${suffix}@example.in`;
    const ownerBEmail = `md-owner-b-${suffix}@example.in`;
    const viewerAEmail = `md-viewer-a-${suffix}@example.in`;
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
        organizationName: `Brand A ${suffix}`,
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
        organizationName: `Brand B ${suffix}`,
      })
      .expect(201);
    const orgBId = regB.body.user.activeOrganization.organizationId as string;
    const csrfB = regB.body.csrfToken as string;
    createdOrgIds.push(orgBId);

    // 1. Save onboarding progress & resume
    await agentA
      .put("/api/v1/onboarding/progress")
      .set("x-csrf-token", csrfA)
      .send({
        onboardingStep: 3,
        businessProfile: {
          businessName: `Brand A Updated ${suffix}`,
          industry: "Personal Care",
          currencyCode: "INR",
          timezone: "Asia/Kolkata",
        },
        salesChannels: ["SHOPIFY", "AMAZON"],
      })
      .expect(200);

    const resumed = await agentA.get("/api/v1/onboarding").expect(200);
    expect(resumed.body.onboardingStep).toBe(3);
    expect(resumed.body.salesChannels).toEqual(["SHOPIFY", "AMAZON"]);

    // 2. Complete onboarding
    const completed = await agentA
      .post("/api/v1/onboarding/complete")
      .set("x-csrf-token", csrfA)
      .send({
        onboardingStep: 6,
        warehouses: [{ name: "Bengaluru FC", code: `BLR-${suffix}`, city: "Bengaluru" }],
        suppliers: [{ name: "Herbal Labs", code: `SUP-${suffix}`, skuCode: `SERUM-${suffix}`, defaultLeadTimeDays: 14 }],
        planningPreferences: {
          defaultReviewPeriodDays: 7,
          targetStockCoverageDays: 35,
          defaultSafetyStockDays: 10,
          safetyStockMethod: "DAYS_OF_COVER",
        },
      })
      .expect(200);
    expect(completed.body.onboardingCompletedAt).toBeTruthy();

    // 3. Create Product, SKU, Warehouse, Supplier, and Supplier-SKU mapping in Org A
    const prodRes = await agentA
      .post("/api/v1/products")
      .set("x-csrf-token", csrfA)
      .send({ productCode: `PROD-${suffix}`, name: "Vitamin C Serum" })
      .expect(201);

    const skuRes = await agentA
      .post("/api/v1/skus")
      .set("x-csrf-token", csrfA)
      .send({
        productId: prodRes.body.id,
        skuCode: `VITC-${suffix}`,
        name: "Vitamin C Serum 30ml",
        variant: "30ml",
        uom: "BOTTLE",
        costBasis: "LANDED",
        unitCost: 145.5,
      })
      .expect(201);

    // Duplicate SKU code in same org rejected with 409
    await agentA
      .post("/api/v1/skus")
      .set("x-csrf-token", csrfA)
      .send({ skuCode: `VITC-${suffix}`, name: "Duplicate" })
      .expect(409);

    const supRes = await agentA
      .post("/api/v1/suppliers")
      .set("x-csrf-token", csrfA)
      .send({
        code: `VEN-${suffix}`,
        name: "Aroma Formulations",
        defaultLeadTimeDays: 12,
        paymentTerms: "Net 30",
      })
      .expect(201);

    await agentA
      .put(`/api/v1/suppliers/${supRes.body.id}/skus`)
      .set("x-csrf-token", csrfA)
      .send({
        skuId: skuRes.body.id,
        supplierSkuRef: "AF-VITC-30",
        unitCost: 140,
        moqUnits: 250,
        orderMultiple: 50,
        leadTimeDays: 10,
        isPrimary: true,
      })
      .expect(200);

    // Archive SKU cleanly
    const archivedSku = await agentA
      .patch(`/api/v1/skus/${skuRes.body.id}/archive`)
      .set("x-csrf-token", csrfA)
      .send({ isActive: false })
      .expect(200);
    expect(archivedSku.body.isActive).toBe(false);

    // 4. Org B cannot read or mutate Org A records
    const orgBProducts = await agentB.get("/api/v1/products").expect(200);
    expect(orgBProducts.body.items).toHaveLength(0);

    await agentB
      .patch(`/api/v1/products/${prodRes.body.id}`)
      .set("x-csrf-token", csrfB)
      .send({ name: "Cross-Tenant Hack" })
      .expect(404);

    // 5. Invite Viewer into Org A and assert 403 on Master Data write
    const inv = await agentA
      .post("/api/v1/organizations/invitations")
      .set("x-csrf-token", csrfA)
      .send({ email: viewerAEmail, role: "VIEWER" })
      .expect(201);

    const viewerReg = await viewerAgent
      .post("/api/v1/auth/register")
      .send({
        email: viewerAEmail,
        password: "ViewerPassword!2026",
        fullName: "Viewer A",
        organizationName: `Temp Org ${suffix}`,
      })
      .expect(201);
    createdOrgIds.push(viewerReg.body.user.activeOrganization.organizationId as string);

    await viewerAgent
      .post("/api/v1/organizations/invitations/accept")
      .set("x-csrf-token", viewerReg.body.csrfToken)
      .send({ token: inv.body.devPreviewToken })
      .expect(200);

    await viewerAgent
      .post("/api/v1/warehouses")
      .set("x-csrf-token", viewerReg.body.csrfToken)
      .send({ code: "VIEW-WH", name: "Unauthorized" })
      .expect(403);
  });
});
