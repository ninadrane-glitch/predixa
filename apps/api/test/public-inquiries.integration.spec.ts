import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type INestApplication, RequestMethod, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@aii/database";
import { AppModule } from "../src/app.module.js";

describe("Public contact & demo-requests persistence (integration)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  const createdIds: string[] = [];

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
    if (createdIds.length > 0) {
      await prisma.publicInquiry.deleteMany({
        where: { id: { in: createdIds } },
      });
    }
    await prisma.$disconnect();
    await app.close();
  });

  it("persists valid contact and demo-request submissions and rejects invalid DTOs", async () => {
    const suffix = randomUUID().slice(0, 8);
    const server = app.getHttpServer();

    await request(server)
      .post("/api/v1/public/contact")
      .send({ fullName: "A", workEmail: "invalid", message: "short" })
      .expect(400);

    const contactRes = await request(server)
      .post("/api/v1/public/contact")
      .send({
        fullName: "Ananya Verma",
        workEmail: `ananya-${suffix}@brand.in`,
        companyName: "Kaya Brand",
        message: "Testing PostgreSQL persistence for contact inquiries.",
      })
      .expect(201);

    createdIds.push(contactRes.body.id as string);

    const demoRes = await request(server)
      .post("/api/v1/public/demo-requests")
      .send({
        fullName: "Rohan Mehta",
        workEmail: `rohan-${suffix}@brand.in`,
        companyName: "Veda Essentials",
        warehouseBand: "2-5",
        skuBand: "250-1,000",
        primaryChallenge: "Regional warehouse rebalancing",
      })
      .expect(201);

    createdIds.push(demoRes.body.id as string);

    const persisted = await prisma.publicInquiry.findMany({
      where: { id: { in: createdIds } },
    });
    expect(persisted).toHaveLength(2);
  });
});
