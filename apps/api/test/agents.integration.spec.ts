import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type INestApplication, RequestMethod, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@aii/database";
import {
  beginWorkflowNow,
  drainWorkflows,
  enqueueWorkflow,
  executeAndDrain,
  recoverStaleWorkflows,
} from "@aii/database/agents";
import { runExcessInventoryAnalysis } from "@aii/database/excess-inventory";
import { runDemandAndStockoutIntelligence } from "@aii/database/forecasting";
import { refreshDerivedDataAfterImport } from "@aii/database/imports";
import { runPurchasePlanningAnalysis } from "@aii/database/purchase-planning";
import { runWarehouseTransferAnalysis } from "@aii/database/warehouse-intelligence";
import { AGENT_KEYS, CSRF_HEADER_NAME, type AgentOverview, type WorkflowRunItem } from "@aii/shared";
import { AppModule } from "../src/app.module.js";

const CRON_SECRET = "test-cron-secret-0123456789abcdef";

interface Tenant {
  agent: ReturnType<typeof request.agent>;
  csrf: string;
  organizationId: string;
  userId: string;
}

describe("Agent orchestrator and AI Operations Centre (integration)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let a: Tenant;
  let b: Tenant;
  const emails: string[] = [];
  const orgIds: string[] = [];
  const suffix = randomUUID().slice(0, 8);
  const previousSecret = process.env.AGENT_CRON_SECRET;

  async function register(label: string): Promise<Tenant> {
    const email = `agents-${label}-${suffix}@example.in`;
    emails.push(email);
    const agent = request.agent(app.getHttpServer());
    const res = await agent
      .post("/api/v1/auth/register")
      .send({
        email,
        password: "OwnerPassword!2026",
        fullName: `Agents ${label}`,
        organizationName: `Agents ${label} ${suffix}`,
      })
      .expect(201);
    const organizationId = res.body.user.activeOrganization.organizationId as string;
    orgIds.push(organizationId);
    return {
      agent,
      csrf: res.body.csrfToken as string,
      organizationId,
      userId: res.body.user.id as string,
    };
  }

  /** Two warehouses, one short and one overstocked, with 60 days of sales. */
  async function seedCatalogue(t: Tenant): Promise<void> {
    const { organizationId } = t;
    const [north, south, supplier] = await Promise.all([
      prisma.warehouse.create({ data: { organizationId, code: "NORTH", name: "North" } }),
      prisma.warehouse.create({ data: { organizationId, code: "SOUTH", name: "South" } }),
      prisma.supplier.create({
        data: { organizationId, code: "SUP-1", name: "Supplier One", defaultLeadTimeDays: 10 },
      }),
    ]);
    await prisma.warehouseTransferLane.create({
      data: {
        organizationId,
        sourceWarehouseId: south.id,
        destinationWarehouseId: north.id,
        transitDays: 1,
        transferCostPerUnit: 5,
      },
    });
    const [fast, dead] = await Promise.all([
      prisma.sKU.create({
        data: { organizationId, skuCode: "ITEM-FAST", name: "Fast item", unitCost: 100, sellingPrice: 250 },
      }),
      prisma.sKU.create({
        data: { organizationId, skuCode: "ITEM-DEAD", name: "Dead item", unitCost: 80, sellingPrice: 160 },
      }),
    ]);
    await prisma.supplierSKU.createMany({
      data: [fast, dead].map((s) => ({
        organizationId,
        supplierId: supplier.id,
        skuId: s.id,
        unitCost: 100,
        leadTimeDays: 10,
        moqUnits: 10,
        orderMultiple: 5,
        isPrimary: true,
      })),
    });
    const today = new Date(new Date().toISOString().slice(0, 10));
    const day = (n: number) => new Date(today.getTime() - n * 86_400_000);
    await prisma.salesDaily.createMany({
      data: Array.from({ length: 60 }, (_, i) => i + 1).flatMap((n) => [
        { organizationId, skuId: fast.id, warehouseId: north.id, salesDate: day(n), unitsSold: 10 },
        { organizationId, skuId: fast.id, warehouseId: south.id, salesDate: day(n), unitsSold: 2 },
      ]),
    });
    await prisma.salesDaily.create({
      data: { organizationId, skuId: dead.id, warehouseId: south.id, salesDate: day(100), unitsSold: 1 },
    });
  }

  async function uploadStock(
    t: Tenant,
    rows: Array<[string, string, number]>,
    hoursAgo: number,
  ): Promise<string> {
    const csv = `SKU,Warehouse Code,On Hand Qty\n${rows.map((r) => r.join(",")).join("\n")}\n`;
    const upload = await t.agent
      .post("/api/v1/imports/upload")
      .set(CSRF_HEADER_NAME, t.csrf)
      .field("datasetType", "INVENTORY_SNAPSHOT")
      .field("sourceSystemType", "FILE_UPLOAD")
      .field("sourceSystemName", "MANUAL")
      .attach("file", Buffer.from(csv, "utf8"), `stock-${String(hoursAgo)}.csv`)
      .expect(201);
    const jobId = upload.body.importJob.id as string;
    const confirmed = await t.agent
      .post(`/api/v1/imports/${jobId}/confirm`)
      .set(CSRF_HEADER_NAME, t.csrf)
      .send({
        datasetType: "INVENTORY_SNAPSHOT",
        sourceSystemType: "FILE_UPLOAD",
        sourceSystemName: "MANUAL",
        snapshotAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
        columnMap: {
          SKU: "skuCode",
          "Warehouse Code": "warehouseCode",
          "On Hand Qty": "onHandQty",
        },
        confirmAmbiguousMappings: true,
        processSync: true,
      });
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(201);
    expect(confirmed.body.validRows).toBe(rows.length);
    return jobId;
  }

  const overviewOf = async (t: Tenant) =>
    (await t.agent.get("/api/v1/agents").expect(200)).body as AgentOverview;

  async function waitUntilIdle(t: Tenant): Promise<void> {
    for (let i = 0; i < 100; i++) {
      const active = await prisma.workflowRun.count({
        where: { organizationId: t.organizationId, status: { in: ["RUNNING", "QUEUED"] } },
      });
      if (active === 0) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("Agents did not finish in 10s.");
  }

  /** The business figures, without ids and timestamps. */
  async function figures(organizationId: string) {
    const [risks, excess, proposals] = await Promise.all([
      prisma.stockoutRiskSnapshot.findMany({ where: { organizationId } }),
      prisma.excessInventorySnapshot.findMany({ where: { organizationId } }),
      prisma.recommendation.findMany({
        where: {
          organizationId,
          isLatest: true,
          issueKey: null,
          type: { in: ["PURCHASE_ORDER", "INTER_WAREHOUSE_TRANSFER"] },
        },
      }),
    ]);
    return {
      risks: risks
        .map((r) => [r.skuId, r.warehouseId, r.riskLabel, r.availableQty, r.daysUntilStockout, String(r.forecastDailyDemand)].join("|"))
        .sort(),
      excess: excess
        .map((e) => [e.skuId, e.warehouseId, e.classification, String(e.excessUnits), String(e.excessValueAmount)].join("|"))
        .sort(),
      proposals: proposals
        .map((p) => [p.type, p.skuId, p.sourceWarehouseId, p.warehouseId, p.recommendedQty, String(p.financialImpactAmount)].join("|"))
        .sort(),
    };
  }

  beforeAll(async () => {
    process.env.AGENT_CRON_SECRET = CRON_SECRET;
    prisma = createPrismaClient();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix("api/v1", {
      exclude: [
        { path: "health", method: RequestMethod.GET },
        { path: "ready", method: RequestMethod.GET },
      ],
    });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    a = await register("a");
    b = await register("b");
    await seedCatalogue(a);
  });

  afterAll(async () => {
    if (previousSecret === undefined) delete process.env.AGENT_CRON_SECRET;
    else process.env.AGENT_CRON_SECRET = previousSecret;
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.$disconnect();
    await app.close();
  });

  let firstImportId: string;

  it("refreshes every area after one upload, with no button presses", async () => {
    const { organizationId } = a;
    firstImportId = await uploadStock(
      a,
      [
        ["ITEM-FAST", "NORTH", 20],
        ["ITEM-FAST", "SOUTH", 120],
        ["ITEM-DEAD", "SOUTH", 500],
      ],
      5,
    );

    const runs = (await a.agent.get("/api/v1/agents/runs").expect(200)).body
      .items as WorkflowRunItem[];
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      trigger: "IMPORT_COMPLETED",
      status: "COMPLETED",
      sourceLabel: "stock-5.csv",
    });
    expect(runs[0]!.agents.map((r) => r.agentKey)).toEqual([...AGENT_KEYS]);
    for (const run of runs[0]!.agents) {
      expect(run.status, `${run.agentKey}: ${run.errorMessage ?? ""}`).toBe("COMPLETED");
      expect(run.durationMs).not.toBeNull();
    }

    const byType = async (type: "PURCHASE_ORDER" | "INTER_WAREHOUSE_TRANSFER") =>
      prisma.recommendation.count({ where: { organizationId, isLatest: true, type } });
    expect(await prisma.stockoutRiskSnapshot.count({ where: { organizationId } })).toBe(3);
    expect(await prisma.excessInventorySnapshot.count({ where: { organizationId, isExcess: true } })).toBeGreaterThan(0);
    expect(await byType("PURCHASE_ORDER")).toBeGreaterThan(0);
    expect(await byType("INTER_WAREHOUSE_TRANSFER")).toBeGreaterThan(0);
    expect(await prisma.inventoryAlert.count({ where: { organizationId, status: "OPEN" } })).toBeGreaterThan(0);

    const overview = await overviewOf(a);
    expect(overview.activeWorkflow).toBeNull();
    const procurement = overview.agents.find((x) => x.key === "PROCUREMENT")!;
    expect(procurement.pendingApprovals).toBeGreaterThan(0);
    expect(procurement.lastSuccessAt).not.toBeNull();
  });

  it("starts one run when the same event arrives twice, even at the same moment", async () => {
    const { organizationId } = a;
    const again = await Promise.all(
      [1, 2, 3].map(() =>
        refreshDerivedDataAfterImport({ prisma, organizationId, importJobId: firstImportId }),
      ),
    );
    expect(again.every((r) => !r.triggered)).toBe(true);
    expect(await prisma.workflowRun.count({ where: { organizationId } })).toBe(1);

    const event = { prisma, organizationId, trigger: "SCHEDULE" as const, idempotencyKey: "same" };
    const created = await Promise.all([1, 2, 3, 4].map(() => enqueueWorkflow(event)));
    expect(created.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(created.map((r) => r.id)).size).toBe(1);
    await Promise.all([1, 2, 3].map(() => drainWorkflows({ prisma, organizationId })));
    await waitUntilIdle(a);
    expect(await prisma.agentRun.count({ where: { workflowRunId: created[0]!.id } })).toBe(
      AGENT_KEYS.length,
    );
  });

  it("gives the same figures as running each engine directly", async () => {
    const { organizationId } = a;
    const params = { prisma, organizationId, triggeredByUserId: null };
    // The last agent rewords and links proposals, so compare before it runs.
    const stopBeforeDecisions = {
      runners: {
        DECISIONS: async () => ({ recordsProcessed: 0, recommendationsCount: null, findings: [] }),
      },
    };
    await enqueueWorkflow({ prisma, organizationId, trigger: "SCHEDULE", idempotencyKey: "figures" });
    await drainWorkflows({ prisma, organizationId, ...stopBeforeDecisions });
    const automatic = await figures(organizationId);

    await runDemandAndStockoutIntelligence(params);
    await runWarehouseTransferAnalysis(params);
    await runExcessInventoryAnalysis({ ...params, costBasisPreference: "LATEST_SKU_COST" });
    await runPurchasePlanningAnalysis(params);
    const direct = await figures(organizationId);

    expect(automatic.proposals.length).toBeGreaterThan(1);
    expect(automatic).toEqual(direct);
  });

  it("shows a failure, skips only its dependants, and recovers on retry", async () => {
    const { organizationId } = a;
    let attempts = 0;
    await enqueueWorkflow({ prisma, organizationId, trigger: "SCHEDULE", idempotencyKey: "failing" });
    await drainWorkflows({
      prisma,
      organizationId,
      retryDelaysMs: [1, 1],
      runners: {
        EXCESS_STOCK: () => {
          attempts++;
          return Promise.reject(new Error("Cost file unreadable\n    at secret/path.ts:1"));
        },
      },
    });
    expect(attempts).toBe(3);

    const [failedRun] = (await a.agent.get("/api/v1/agents/runs").expect(200)).body
      .items as WorkflowRunItem[];
    expect(failedRun!.status).toBe("COMPLETED_WITH_ERRORS");
    const statuses = Object.fromEntries(failedRun!.agents.map((x) => [x.agentKey, x.status]));
    expect(statuses).toMatchObject({
      EXCESS_STOCK: "FAILED",
      DECISIONS: "SKIPPED",
      PROCUREMENT: "COMPLETED",
      WAREHOUSE_OPTIMIZATION: "COMPLETED",
    });
    const failed = failedRun!.agents.find((x) => x.agentKey === "EXCESS_STOCK")!;
    expect(failed.errorMessage).toBe("Cost file unreadable");
    expect(failed.attempt).toBe(3);
    expect(failedRun!.agents.find((x) => x.agentKey === "DECISIONS")!.skipReason).toContain(
      "Dead & Excess Stock",
    );
    expect((await overviewOf(a)).agents.find((x) => x.key === "EXCESS_STOCK")!.canRetry).toBe(true);

    const completed = failedRun!.agents.find((x) => x.agentKey === "PROCUREMENT")!;
    await a.agent
      .post(`/api/v1/agents/runs/${completed.id}/retry`)
      .set(CSRF_HEADER_NAME, a.csrf)
      .expect(400);

    const retried = await a.agent
      .post(`/api/v1/agents/runs/${failed.id}/retry`)
      .set(CSRF_HEADER_NAME, a.csrf)
      .expect(202);
    await waitUntilIdle(a);
    const after = (await a.agent.get(`/api/v1/agents/runs/${retried.body.id as string}`).expect(200))
      .body as WorkflowRunItem;
    expect(after.trigger).toBe("RETRY");
    expect(after.agents.map((x) => [x.agentKey, x.status])).toEqual([
      ["EXCESS_STOCK", "COMPLETED"],
      ["DECISIONS", "COMPLETED"],
    ]);
    // The same failure cannot be retried a second time.
    await a.agent
      .post(`/api/v1/agents/runs/${failed.id}/retry`)
      .set(CSRF_HEADER_NAME, a.csrf)
      .expect(409);
  });

  it("runs one workflow at a time and never loses an upload that arrives meanwhile", async () => {
    const { organizationId } = a;
    const active = await beginWorkflowNow({
      prisma,
      organizationId,
      trigger: "MANUAL",
      idempotencyKey: `held-${suffix}`,
      triggeredByUserId: null,
    });
    await a.agent.post("/api/v1/agents/workflows").set(CSRF_HEADER_NAME, a.csrf).expect(409);

    const older = await enqueueWorkflow({ prisma, organizationId, trigger: "SCHEDULE", idempotencyKey: "w1" });
    await new Promise((r) => setTimeout(r, 5));
    const newer = await enqueueWorkflow({ prisma, organizationId, trigger: "SCHEDULE", idempotencyKey: "w2" });
    // The slot is taken, so this returns at once and leaves the work queued.
    expect(await drainWorkflows({ prisma, organizationId })).toEqual([]);
    expect((await overviewOf(a)).queuedCount).toBe(2);

    await executeAndDrain({ prisma, organizationId, workflowRunId: active.id });
    const statusOf = async (id: string) =>
      (await prisma.workflowRun.findUniqueOrThrow({ where: { id } })).status;
    expect(await statusOf(active.id)).toBe("COMPLETED");
    expect(await statusOf(newer.id)).toBe("COMPLETED");
    expect(await statusOf(older.id)).toBe("SUPERSEDED");
  });

  it("frees the organization after a crash and lets the lost step be retried", async () => {
    const { organizationId } = a;
    const run = await beginWorkflowNow({
      prisma,
      organizationId,
      trigger: "MANUAL",
      idempotencyKey: `crash-${suffix}`,
      triggeredByUserId: null,
    });
    await prisma.agentRun.createMany({
      data: [
        { organizationId, workflowRunId: run.id, agentKey: "EXCESS_STOCK", position: 4, status: "RUNNING" },
        { organizationId, workflowRunId: run.id, agentKey: "PROCUREMENT", position: 5, status: "QUEUED" },
      ],
    });
    // Still fresh: another process may be working on it.
    expect(await recoverStaleWorkflows({ prisma, organizationId })).toBe(0);
    await prisma.workflowRun.update({
      where: { id: run.id },
      data: { heartbeatAt: new Date(Date.now() - 10 * 60_000) },
    });

    const overview = await overviewOf(a);
    expect(overview.activeWorkflow).toBeNull();
    const lost = overview.agents.find((x) => x.key === "EXCESS_STOCK")!;
    expect(lost).toMatchObject({ canRetry: true });
    const retried = await a.agent
      .post(`/api/v1/agents/runs/${lost.lastRun!.id}/retry`)
      .set(CSRF_HEADER_NAME, a.csrf)
      .expect(202);
    await waitUntilIdle(a);
    const after = (await a.agent.get(`/api/v1/agents/runs/${retried.body.id as string}`).expect(200))
      .body as WorkflowRunItem;
    // Procurement does not depend on the lost step, but was never reached.
    expect(after.agents.map((x) => x.agentKey)).toEqual(["EXCESS_STOCK", "PROCUREMENT", "DECISIONS"]);
    expect(after.status).toBe("COMPLETED");
  });

  it("keeps what people decided when new stock is uploaded", async () => {
    const { organizationId } = a;
    const fast = await prisma.sKU.findFirstOrThrow({ where: { organizationId, skuCode: "ITEM-FAST" } });
    const latest = (type: "PURCHASE_ORDER" | "INTER_WAREHOUSE_TRANSFER") =>
      prisma.recommendation.findMany({
        where: { organizationId, isLatest: true, type, skuId: fast.id },
        include: { warehouse: { select: { code: true } } },
      });
    const purchase = (await latest("PURCHASE_ORDER")).find((r) => r.warehouse?.code === "NORTH")!;
    const transfer = (await latest("INTER_WAREHOUSE_TRANSFER"))[0]!;

    await a.agent
      .patch(`/api/v1/purchase-planning/recommendations/${purchase.id}/edit`)
      .set(CSRF_HEADER_NAME, a.csrf)
      .send({ editedQty: 333, note: "Festive season" })
      .expect(200);
    await a.agent
      .post(`/api/v1/warehouse-intelligence/recommendations/${transfer.id}/approve`)
      .set(CSRF_HEADER_NAME, a.csrf)
      .send({})
      .expect((res) => {
        if (res.status !== 201) throw new Error(`approve ${String(res.status)} ${JSON.stringify(res.body)}`);
      });

    const upload = (north: number, hoursAgo: number) =>
      uploadStock(
        a,
        [
          ["ITEM-FAST", "NORTH", north],
          ["ITEM-FAST", "SOUTH", 120],
          ["ITEM-DEAD", "SOUTH", 500],
        ],
        hoursAgo,
      );
    await upload(5, 3);

    const edited = await prisma.recommendation.findUniqueOrThrow({ where: { id: purchase.id } });
    expect(edited).toMatchObject({ isLatest: true, editedQty: 333, lifecycleStatus: "EDITED" });
    const moved = await prisma.recommendation.findUniqueOrThrow({ where: { id: transfer.id } });
    expect(moved).toMatchObject({
      isLatest: true,
      lifecycleStatus: "APPROVED",
      recommendedQty: transfer.recommendedQty,
      approvedQty: transfer.recommendedQty,
    });
    // One live proposal each: nothing was suggested again alongside them.
    expect((await latest("PURCHASE_ORDER")).filter((r) => r.warehouse?.code === "NORTH")).toHaveLength(1);
    expect(await latest("INTER_WAREHOUSE_TRANSFER")).toHaveLength(1);

    await a.agent
      .post(`/api/v1/purchase-planning/recommendations/${purchase.id}/approve`)
      .set(CSRF_HEADER_NAME, a.csrf)
      .send({})
      .expect(201);
    await upload(2, 1);
    const draft = await a.agent
      .post(`/api/v1/purchase-planning/recommendations/${purchase.id}/create-po-draft`)
      .set(CSRF_HEADER_NAME, a.csrf)
      .send({})
      .expect(201);
    const [line] = await prisma.purchaseOrderItem.findMany({
      where: { organizationId, purchaseOrder: { sourceRecommendationId: purchase.id } },
    });
    expect(draft.body).toBeTruthy();
    expect(line!.orderedQty).toBe(333);
  });

  it("keeps organizations apart", async () => {
    const own = (await a.agent.get("/api/v1/agents/runs").expect(200)).body.items as WorkflowRunItem[];
    const theirs = own[0]!;
    await b.agent.get(`/api/v1/agents/runs/${theirs.id}`).expect(404);
    await b.agent
      .post(`/api/v1/agents/runs/${theirs.agents[0]!.id}/retry`)
      .set(CSRF_HEADER_NAME, b.csrf)
      .expect(404);
    expect((await b.agent.get("/api/v1/agents/runs").expect(200)).body.total).toBe(0);
    const overview = await overviewOf(b);
    expect(overview.agents.every((x) => x.lastRun === null && x.pendingApprovals === 0)).toBe(true);

    // A run in one organization neither blocks nor touches another's.
    const before = await prisma.workflowRun.count({ where: { organizationId: a.organizationId } });
    const held = await beginWorkflowNow({
      prisma,
      organizationId: a.organizationId,
      trigger: "MANUAL",
      idempotencyKey: `held2-${suffix}`,
      triggeredByUserId: null,
    });
    await b.agent
      .post("/api/v1/agents/workflows")
      .set(CSRF_HEADER_NAME, b.csrf)
      .send({ organizationId: a.organizationId })
      .expect(202);
    await waitUntilIdle(b);
    await executeAndDrain({ prisma, organizationId: a.organizationId, workflowRunId: held.id });
    expect(await prisma.workflowRun.count({ where: { organizationId: a.organizationId } })).toBe(before + 1);
    expect(await prisma.workflowRun.count({ where: { organizationId: b.organizationId } })).toBe(1);
  });

  it("enforces roles and settings rules", async () => {
    await request(app.getHttpServer()).get("/api/v1/agents").expect(401);

    const patch = (key: string, body: object) =>
      a.agent.patch(`/api/v1/agents/${key}/settings`).set(CSRF_HEADER_NAME, a.csrf).send(body);
    await patch("DEMAND_FORECASTING", { isEnabled: false }).expect(400);
    await patch("NOT_AN_AGENT", { isEnabled: false }).expect(400);
    await patch("PROCUREMENT", { dailyHour: 6 }).expect(400);
    await patch("DATA_INTELLIGENCE", { dailyHour: 24 }).expect(400);
    await patch("PROCUREMENT", {}).expect(400);
    await patch("EXCESS_STOCK", { isEnabled: false }).expect(200);

    const started = await a.agent
      .post("/api/v1/agents/workflows")
      .set(CSRF_HEADER_NAME, a.csrf)
      .expect(202);
    await waitUntilIdle(a);
    const run = (await a.agent.get(`/api/v1/agents/runs/${started.body.id as string}`).expect(200))
      .body as WorkflowRunItem;
    expect(run.status).toBe("COMPLETED");
    expect(run.agents.find((x) => x.agentKey === "EXCESS_STOCK")!.status).toBe("SKIPPED");
    // Switched off is a choice, not a fault: the rest still runs.
    expect(run.agents.find((x) => x.agentKey === "DECISIONS")!.status).toBe("COMPLETED");
    await patch("EXCESS_STOCK", { isEnabled: true }).expect(200);

    await prisma.organizationMember.updateMany({
      where: { organizationId: a.organizationId, userId: a.userId },
      data: { role: "VIEWER" },
    });
    await a.agent.get("/api/v1/agents").expect(200);
    await a.agent.post("/api/v1/agents/workflows").set(CSRF_HEADER_NAME, a.csrf).expect(403);
    await patch("EXCESS_STOCK", { isEnabled: false }).expect(403);
    await prisma.organizationMember.updateMany({
      where: { organizationId: a.organizationId, userId: a.userId },
      data: { role: "OWNER" },
    });
  });

  it("runs a due daily refresh once, and only for the right secret", async () => {
    const server = app.getHttpServer();
    const trigger = (secret?: string) => {
      const req = request(server).post("/api/v1/agents/schedules/run-due");
      return secret === undefined ? req : req.set("x-cron-secret", secret);
    };
    await trigger().expect(404);
    await trigger("wrong-secret-0123456789abcdef000").expect(404);

    await a.agent
      .patch("/api/v1/agents/DATA_INTELLIGENCE/settings")
      .set(CSRF_HEADER_NAME, a.csrf)
      .send({ dailyHour: 0 })
      .expect(200);
    const scheduledRuns = () =>
      prisma.workflowRun.count({
        where: {
          organizationId: a.organizationId,
          idempotencyKey: { startsWith: "schedule:" },
        },
      });
    await trigger(CRON_SECRET).expect(202);
    await waitUntilIdle(a);
    expect(await scheduledRuns()).toBe(1);
    await trigger(CRON_SECRET).expect(202);
    await waitUntilIdle(a);
    expect(await scheduledRuns()).toBe(1);
  });
});
