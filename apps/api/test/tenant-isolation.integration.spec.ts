import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type INestApplication, RequestMethod, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@aii/database";
import { AppModule } from "../src/app.module.js";

/**
 * End-to-end multi-tenant auth, RBAC, CSRF, token rotation, and PostgreSQL composite-FK isolation suite.
 * Requires a live PostgreSQL instance configured via DATABASE_URL (`pnpm --filter @aii/api test:integration`).
 */
describe("Multi-tenant security & PostgreSQL FK isolation (integration)", () => {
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

  it("supports registration, org creation, org switching, invitations, RBAC, CSRF, refresh rotation, and blocks cross-tenant access", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerEmail = `owner-${suffix}@example.in`;
    const analystEmail = `analyst-${suffix}@example.in`;
    createdUserEmails.push(ownerEmail, analystEmail);

    const server = app.getHttpServer();
    const ownerAgent = request.agent(server);

    // 1. Register Owner + Org A
    const regRes = await ownerAgent
      .post("/api/v1/auth/register")
      .send({
        email: ownerEmail,
        password: "OwnerPassword!2026",
        fullName: "Owner Test",
        organizationName: `Alpha Brand ${suffix}`,
      })
      .expect(201);

    const orgAId = regRes.body.user.activeOrganization.organizationId as string;
    const ownerCsrf1 = regRes.body.csrfToken as string;
    createdOrgIds.push(orgAId);

    // 2. Reject cookie-authenticated mutation without CSRF header
    await ownerAgent
      .post("/api/v1/organizations")
      .send({ name: `Blocked Without CSRF ${suffix}` })
      .expect(403);

    // 3. Create Org B with valid CSRF header
    const createOrgBRes = await ownerAgent
      .post("/api/v1/organizations")
      .set("x-csrf-token", ownerCsrf1)
      .send({ name: `Beta Brand ${suffix}` })
      .expect(201);

    const orgBId = createOrgBRes.body.user.activeOrganization.organizationId as string;
    createdOrgIds.push(orgBId);
    expect(createOrgBRes.body.user.memberships).toHaveLength(2);

    // 4. Switch back to Org A
    await ownerAgent
      .post("/api/v1/organizations/switch")
      .set("x-csrf-token", ownerCsrf1)
      .send({ organizationId: orgAId })
      .expect(200);

    // 5. Invite Analyst to Org A only
    const inviteRes = await ownerAgent
      .post("/api/v1/organizations/invitations")
      .set("x-csrf-token", ownerCsrf1)
      .send({ email: analystEmail, role: "ANALYST" })
      .expect(201);

    const inviteToken = inviteRes.body.devPreviewToken as string;
    expect(inviteToken).toBeTruthy();

    // 6. Analyst registers own Org C, then accepts Org A invitation
    const analystAgent = request.agent(server);
    const analystReg = await analystAgent
      .post("/api/v1/auth/register")
      .send({
        email: analystEmail,
        password: "AnalystPassword!2026",
        fullName: "Analyst Test",
        organizationName: `Gamma Brand ${suffix}`,
      })
      .expect(201);

    const orgCId = analystReg.body.user.activeOrganization.organizationId as string;
    const analystCsrf = analystReg.body.csrfToken as string;
    createdOrgIds.push(orgCId);

    await analystAgent
      .post("/api/v1/organizations/invitations/accept")
      .set("x-csrf-token", analystCsrf)
      .send({ token: inviteToken })
      .expect(200);

    // 7. Analyst cannot switch to Org B (not a member)
    await analystAgent
      .post("/api/v1/organizations/switch")
      .set("x-csrf-token", analystCsrf)
      .send({ organizationId: orgBId })
      .expect(403);

    // 8. Analyst cannot invite teammates in Org A (RBAC: OWNER/ADMIN only)
    await analystAgent
      .post("/api/v1/organizations/invitations")
      .set("x-csrf-token", analystCsrf)
      .send({ email: `another-${suffix}@example.in`, role: "VIEWER" })
      .expect(403);

    // 9. Reject non-whitelisted organizationId injection in DTOs for both ANALYST (403) and OWNER (400)
    await analystAgent
      .patch("/api/v1/organizations/current")
      .set("x-csrf-token", analystCsrf)
      .send({ organizationId: orgBId, name: "Hijack Attempt" })
      .expect(403);

    await ownerAgent
      .patch("/api/v1/organizations/current")
      .set("x-csrf-token", ownerCsrf1)
      .send({ organizationId: orgBId, name: "Spoof Attempt" })
      .expect(400);

    // 10. Database-level composite FK prevention: Org B PO cannot reference Org A Supplier
    const supplierA = await prisma.supplier.create({
      data: {
        organizationId: orgAId,
        code: `SUP-A-${suffix}`,
        name: "Org A Supplier",
      },
    });
    const warehouseB = await prisma.warehouse.create({
      data: {
        organizationId: orgBId,
        code: `WH-B-${suffix}`,
        name: "Org B Warehouse",
      },
    });

    await expect(
      prisma.purchaseOrder.create({
        data: {
          organizationId: orgBId,
          poNumber: `PO-CROSS-${suffix}`,
          supplierId: supplierA.id,
          destinationWarehouseId: warehouseB.id,
          status: "UNCONFIRMED",
          orderDate: new Date(),
        },
      }),
    ).rejects.toThrow();

    // 11. Refresh token rotation & logout
    await ownerAgent
      .post("/api/v1/auth/refresh")
      .set("x-csrf-token", ownerCsrf1)
      .expect(200);

    await ownerAgent
      .post("/api/v1/auth/logout")
      .set("x-csrf-token", ownerCsrf1)
      .expect(200);

    await ownerAgent.get("/api/v1/auth/me").expect(401);
  });
});
