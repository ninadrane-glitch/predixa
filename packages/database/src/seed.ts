import { hash, type Algorithm, type Version } from "@node-rs/argon2";
import { DEFAULT_CURRENCY_CODE, DEFAULT_TIMEZONE } from "@aii/shared";
import { config as loadEnv } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPrismaClient, type PrismaClient } from "./index.js";

const __seedDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(__seedDir, "../../../.env") });
loadEnv();

export const DEV_SEED_ORG_PRIMARY_SLUG = "demo-d2c-north-dev";
export const DEV_SEED_ORG_SECONDARY_SLUG = "demo-d2c-west-dev";
export const DEV_OWNER_EMAIL = "owner@demo-d2c.local";
export const DEV_VIEWER_EMAIL = "viewer@demo-d2c.local";
const DEV_DEFAULT_PASSWORD = "DevOnlyPass!2026";

/**
 * Dev seed organizations ship with warehouses, suppliers, SKUs and sales history
 * already in place, so they must also be marked onboarded. Without this the
 * `requireOnboardingComplete` gate in the web app redirects every `/app/*` route
 * back to `/onboarding` and none of the seeded data is reachable.
 */
const DEV_SEED_ONBOARDING_COMPLETED_AT = new Date("2026-12-18T10:00:00.000Z");
const DEV_SEED_COMPLETED_ONBOARDING = {
  onboardingStep: 6,
  onboardingCompletedAt: DEV_SEED_ONBOARDING_COMPLETED_AT,
} as const;

/**
 * Ensures development seed data can never run in a production environment.
 */
export function assertSafeDevSeedEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (env.NODE_ENV === "production") {
    throw new Error(
      "Refusing to run development seed when NODE_ENV=production.",
    );
  }
}

export async function runDevSeed(
  prisma: Pick<PrismaClient, "organization" | "user" | "organizationMember">,
  env: NodeJS.ProcessEnv = process.env,
) {
  assertSafeDevSeedEnvironment(env);

  const passwordHash = await hash(DEV_DEFAULT_PASSWORD, {
    algorithm: 2 as Algorithm, // Argon2id
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
    version: 1 as Version, // V0x13
  });

  const primaryOrg = await prisma.organization.upsert({
    where: { slug: DEV_SEED_ORG_PRIMARY_SLUG },
    update: {
      name: "Demo D2C Brand North (Dev Only)",
      currencyCode: DEFAULT_CURRENCY_CODE,
      timezone: DEFAULT_TIMEZONE,
      isDemoOrg: true,
      ...DEV_SEED_COMPLETED_ONBOARDING,
    },
    create: {
      name: "Demo D2C Brand North (Dev Only)",
      slug: DEV_SEED_ORG_PRIMARY_SLUG,
      currencyCode: DEFAULT_CURRENCY_CODE,
      timezone: DEFAULT_TIMEZONE,
      isDemoOrg: true,
      ...DEV_SEED_COMPLETED_ONBOARDING,
    },
  });

  const secondaryOrg = await prisma.organization.upsert({
    where: { slug: DEV_SEED_ORG_SECONDARY_SLUG },
    update: {
      name: "Demo D2C Brand West (Dev Only)",
      currencyCode: DEFAULT_CURRENCY_CODE,
      timezone: DEFAULT_TIMEZONE,
      isDemoOrg: true,
      ...DEV_SEED_COMPLETED_ONBOARDING,
    },
    create: {
      name: "Demo D2C Brand West (Dev Only)",
      slug: DEV_SEED_ORG_SECONDARY_SLUG,
      currencyCode: DEFAULT_CURRENCY_CODE,
      timezone: DEFAULT_TIMEZONE,
      isDemoOrg: true,
      ...DEV_SEED_COMPLETED_ONBOARDING,
    },
  });

  const ownerUser = await prisma.user.upsert({
    where: { email: DEV_OWNER_EMAIL },
    update: {
      fullName: "Dev Multi-Org Owner",
      passwordHash,
      isActive: true,
    },
    create: {
      email: DEV_OWNER_EMAIL,
      fullName: "Dev Multi-Org Owner",
      passwordHash,
      isActive: true,
    },
  });

  const viewerUser = await prisma.user.upsert({
    where: { email: DEV_VIEWER_EMAIL },
    update: {
      fullName: "Dev North Viewer",
      passwordHash,
      isActive: true,
    },
    create: {
      email: DEV_VIEWER_EMAIL,
      fullName: "Dev North Viewer",
      passwordHash,
      isActive: true,
    },
  });

  await prisma.organizationMember.upsert({
    where: {
      organizationId_userId: {
        organizationId: primaryOrg.id,
        userId: ownerUser.id,
      },
    },
    update: { role: "OWNER", isDefault: true, isActive: true },
    create: {
      organizationId: primaryOrg.id,
      userId: ownerUser.id,
      role: "OWNER",
      isDefault: true,
      isActive: true,
    },
  });

  await prisma.organizationMember.upsert({
    where: {
      organizationId_userId: {
        organizationId: secondaryOrg.id,
        userId: ownerUser.id,
      },
    },
    update: { role: "MANAGER", isDefault: false, isActive: true },
    create: {
      organizationId: secondaryOrg.id,
      userId: ownerUser.id,
      role: "MANAGER",
      isDefault: false,
      isActive: true,
    },
  });

  await prisma.organizationMember.upsert({
    where: {
      organizationId_userId: {
        organizationId: primaryOrg.id,
        userId: viewerUser.id,
      },
    },
    update: { role: "VIEWER", isDefault: true, isActive: true },
    create: {
      organizationId: primaryOrg.id,
      userId: viewerUser.id,
      role: "VIEWER",
      isDefault: true,
      isActive: true,
    },
  });

  return { primaryOrg, secondaryOrg, ownerUser, viewerUser };
}

/**
 * Seeds comprehensive deterministic inventory, demand, PO, transfer, and edge-case scenarios
 * strictly in non-production environments (blocked when NODE_ENV=production).
 */
export async function seedDevInventoryScenarios(
  prisma: PrismaClient,
  organizationId: string,
  env: NodeJS.ProcessEnv = process.env,
  anchorDate: Date = new Date("2026-12-17T12:00:00.000Z"),
) {
  assertSafeDevSeedEnvironment(env);

  const source = await prisma.sourceSystem.upsert({
    where: { organizationId_code: { organizationId, code: "DEV_SEED_WMS" } },
    update: {},
    create: {
      organizationId,
      code: "DEV_SEED_WMS",
      name: "Dev Seed WMS (Dev Only)",
      type: "UNICOMMERCE",
      isActive: true,
    },
  });

  const whBlr = await prisma.warehouse.upsert({
    where: { organizationId_code: { organizationId, code: "BLR-01" } },
    update: {},
    create: {
      organizationId,
      code: "BLR-01",
      name: "Bengaluru Central Hub",
      city: "Bengaluru",
      state: "Karnataka",
    },
  });

  const whMum = await prisma.warehouse.upsert({
    where: { organizationId_code: { organizationId, code: "MUM-01" } },
    update: {},
    create: {
      organizationId,
      code: "MUM-01",
      name: "Mumbai West FC",
      city: "Mumbai",
      state: "Maharashtra",
    },
  });

  const supWithLead = await prisma.supplier.upsert({
    where: { organizationId_code: { organizationId, code: "SUP-AROMA" } },
    update: { defaultLeadTimeDays: 10 },
    create: {
      organizationId,
      code: "SUP-AROMA",
      name: "Aroma Formulations Pvt Ltd",
      defaultLeadTimeDays: 10,
    },
  });

  const supNoLead = await prisma.supplier.upsert({
    where: { organizationId_code: { organizationId, code: "SUP-NO-LT" } },
    update: { defaultLeadTimeDays: null },
    create: {
      organizationId,
      code: "SUP-NO-LT",
      name: "Unverified Vendor (No Lead Time)",
      defaultLeadTimeDays: null,
    },
  });

  const skuSpecs = [
    { skuCode: "DEV-EXCESS-01", name: "Excess Hair Oil 200ml", unitCost: 150, leadDays: 10, supId: supWithLead.id },
    { skuCode: "DEV-PARTIAL-02", name: "Partial Stockout Serum 30ml", unitCost: 220, leadDays: 10, supId: supWithLead.id },
    { skuCode: "DEV-ZERO-03", name: "Zero Demand Cleanser 100ml", unitCost: 100, leadDays: 10, supId: supWithLead.id },
    { skuCode: "DEV-SHORT-04", name: "Short History Toner 150ml", unitCost: 180, leadDays: 10, supId: supWithLead.id },
    { skuCode: "DEV-NEGCORR-05", name: "Negative Correction Balm", unitCost: 140, leadDays: 10, supId: supWithLead.id },
    { skuCode: "DEV-STALE-06", name: "Stale Snapshot Cream", unitCost: 190, leadDays: 10, supId: supWithLead.id },
    { skuCode: "DEV-NOLT-07", name: "Missing Lead Time Mist", unitCost: 130, leadDays: null, supId: supNoLead.id },
    { skuCode: "DEV-NOCOST-08", name: "Missing Cost Gel", unitCost: null, leadDays: 10, supId: supWithLead.id },
  ];

  const skuByCode = new Map<string, string>();
  for (const spec of skuSpecs) {
    const row = await prisma.sKU.upsert({
      where: { organizationId_skuCode: { organizationId, skuCode: spec.skuCode } },
      update: { unitCost: spec.unitCost },
      create: {
        organizationId,
        skuCode: spec.skuCode,
        name: spec.name,
        unitCost: spec.unitCost,
        safetyStockDays: 7,
      },
    });
    skuByCode.set(spec.skuCode, row.id);

    await prisma.supplierSKU.upsert({
      where: {
        organizationId_supplierId_skuId: {
          organizationId,
          supplierId: spec.supId,
          skuId: row.id,
        },
      },
      update: { leadTimeDays: spec.leadDays, isPrimary: true, isActive: true },
      create: {
        organizationId,
        supplierId: spec.supId,
        skuId: row.id,
        unitCost: spec.unitCost,
        leadTimeDays: spec.leadDays,
        isPrimary: true,
        isActive: true,
      },
    });
  }

  const dayIso = (offsetDays: number) => {
    const d = new Date(anchorDate);
    d.setUTCDate(d.getUTCDate() + offsetDays);
    return d;
  };

  // Fresh snapshot + stale snapshot
  const freshSnap = await prisma.inventorySnapshot.upsert({
    where: {
      organizationId_logicalSnapshotKey: {
        organizationId,
        logicalSnapshotKey: "DEV_SEED:FRESH",
      },
    },
    update: {},
    create: {
      organizationId,
      warehouseId: whBlr.id,
      sourceSystemId: source.id,
      snapshotAt: dayIso(-1),
      logicalSnapshotKey: "DEV_SEED:FRESH",
      externalRef: "dev-seed-fresh",
    },
  });

  const staleSnap = await prisma.inventorySnapshot.upsert({
    where: {
      organizationId_logicalSnapshotKey: {
        organizationId,
        logicalSnapshotKey: "DEV_SEED:STALE",
      },
    },
    update: {},
    create: {
      organizationId,
      warehouseId: whBlr.id,
      sourceSystemId: source.id,
      snapshotAt: dayIso(-15),
      logicalSnapshotKey: "DEV_SEED:STALE",
      externalRef: "dev-seed-stale",
    },
  });

  const snapRows: Array<{
    snapshotId: string;
    skuCode: string;
    warehouseId: string;
    onHandQty: number;
    reservedQty: number;
    damagedQty: number;
    blockedQty: number;
    inTransitQty: number | null;
  }> = [
    { snapshotId: freshSnap.id, skuCode: "DEV-EXCESS-01", warehouseId: whBlr.id, onHandQty: 500, reservedQty: 20, damagedQty: 0, blockedQty: 0, inTransitQty: null },
    { snapshotId: freshSnap.id, skuCode: "DEV-EXCESS-01", warehouseId: whMum.id, onHandQty: 120, reservedQty: 10, damagedQty: 0, blockedQty: 0, inTransitQty: 15 },
    { snapshotId: freshSnap.id, skuCode: "DEV-PARTIAL-02", warehouseId: whBlr.id, onHandQty: 30, reservedQty: 5, damagedQty: 0, blockedQty: 0, inTransitQty: null },
    { snapshotId: freshSnap.id, skuCode: "DEV-ZERO-03", warehouseId: whBlr.id, onHandQty: 40, reservedQty: 0, damagedQty: 0, blockedQty: 0, inTransitQty: null },
    { snapshotId: freshSnap.id, skuCode: "DEV-SHORT-04", warehouseId: whBlr.id, onHandQty: 50, reservedQty: 0, damagedQty: 0, blockedQty: 0, inTransitQty: null },
    { snapshotId: freshSnap.id, skuCode: "DEV-NEGCORR-05", warehouseId: whBlr.id, onHandQty: 10, reservedQty: 0, damagedQty: 0, blockedQty: 0, inTransitQty: null },
    { snapshotId: staleSnap.id, skuCode: "DEV-STALE-06", warehouseId: whBlr.id, onHandQty: 75, reservedQty: 5, damagedQty: 0, blockedQty: 0, inTransitQty: null },
    { snapshotId: freshSnap.id, skuCode: "DEV-NOLT-07", warehouseId: whBlr.id, onHandQty: 90, reservedQty: 0, damagedQty: 0, blockedQty: 0, inTransitQty: null },
    { snapshotId: freshSnap.id, skuCode: "DEV-NOCOST-08", warehouseId: whBlr.id, onHandQty: 300, reservedQty: 0, damagedQty: 0, blockedQty: 0, inTransitQty: null },
  ];

  await prisma.inventorySnapshotItem.createMany({
    data: snapRows.map((r) => ({
      organizationId,
      snapshotId: r.snapshotId,
      skuId: skuByCode.get(r.skuCode)!,
      warehouseId: r.warehouseId,
      onHandQty: r.onHandQty,
      reservedQty: r.reservedQty,
      damagedQty: r.damagedQty,
      blockedQty: r.blockedQty,
      inTransitQty: r.inTransitQty,
      sourceRef: "dev-seed",
    })),
    skipDuplicates: true,
  });

  // Negative shrinkage movement after fresh snapshot on DEV-NEGCORR-05
  const existingShrink = await prisma.inventoryMovement.findFirst({
    where: {
      organizationId,
      skuId: skuByCode.get("DEV-NEGCORR-05")!,
      externalRef: "DEV_SEED_SHRINK_1",
    },
  });
  if (!existingShrink) {
    await prisma.inventoryMovement.create({
      data: {
        organizationId,
        skuId: skuByCode.get("DEV-NEGCORR-05")!,
        warehouseId: whBlr.id,
        sourceSystemId: source.id,
        movementType: "ADJUSTMENT",
        quantityDelta: -15,
        occurredAt: anchorDate,
        externalRef: "DEV_SEED_SHRINK_1",
      },
    });
  }

  // Sales daily history across 30 days
  const salesData: Array<{
    organizationId: string;
    skuId: string;
    warehouseId: string;
    sourceSystemId: string;
    channel: string;
    salesDate: Date;
    unitsSold: number;
    logicalRowKey: string;
  }> = [];

  for (let i = 0; i < 30; i++) {
    const dt = dayIso(-i);
    const iso = dt.toISOString().slice(0, 10);
    salesData.push(
      {
        organizationId,
        skuId: skuByCode.get("DEV-EXCESS-01")!,
        warehouseId: whBlr.id,
        sourceSystemId: source.id,
        channel: "SHOPIFY",
        salesDate: dt,
        unitsSold: 10,
        logicalRowKey: `DEV:${iso}:EXCESS01:BLR`,
      },
      {
        organizationId,
        skuId: skuByCode.get("DEV-EXCESS-01")!,
        warehouseId: whMum.id,
        sourceSystemId: source.id,
        channel: "SHOPIFY",
        salesDate: dt,
        unitsSold: 5,
        logicalRowKey: `DEV:${iso}:EXCESS01:MUM`,
      },
      {
        organizationId,
        skuId: skuByCode.get("DEV-PARTIAL-02")!,
        warehouseId: whBlr.id,
        sourceSystemId: source.id,
        channel: "AMAZON",
        salesDate: dt,
        unitsSold: 5,
        logicalRowKey: `DEV:${iso}:PARTIAL02:BLR`,
      },
      {
        organizationId,
        skuId: skuByCode.get("DEV-ZERO-03")!,
        warehouseId: whBlr.id,
        sourceSystemId: source.id,
        channel: "SHOPIFY",
        salesDate: dt,
        unitsSold: 0,
        logicalRowKey: `DEV:${iso}:ZERO03:BLR`,
      },
      {
        organizationId,
        skuId: skuByCode.get("DEV-NOCOST-08")!,
        warehouseId: whBlr.id,
        sourceSystemId: source.id,
        channel: "SHOPIFY",
        salesDate: dt,
        unitsSold: 4,
        logicalRowKey: `DEV:${iso}:NOCOST08:BLR`,
      },
      {
        organizationId,
        skuId: skuByCode.get("DEV-STALE-06")!,
        warehouseId: whBlr.id,
        sourceSystemId: source.id,
        channel: "SHOPIFY",
        salesDate: dt,
        unitsSold: 3,
        logicalRowKey: `DEV:${iso}:STALE06:BLR`,
      },
      {
        organizationId,
        skuId: skuByCode.get("DEV-NOLT-07")!,
        warehouseId: whBlr.id,
        sourceSystemId: source.id,
        channel: "SHOPIFY",
        salesDate: dt,
        unitsSold: 3,
        logicalRowKey: `DEV:${iso}:NOLT07:BLR`,
      },
    );
    if (i < 3) {
      salesData.push({
        organizationId,
        skuId: skuByCode.get("DEV-SHORT-04")!,
        warehouseId: whBlr.id,
        sourceSystemId: source.id,
        channel: "SHOPIFY",
        salesDate: dt,
        unitsSold: 6,
        logicalRowKey: `DEV:${iso}:SHORT04:BLR`,
      });
    }
    if (i < 15) {
      salesData.push({
        organizationId,
        skuId: skuByCode.get("DEV-NEGCORR-05")!,
        warehouseId: whBlr.id,
        sourceSystemId: source.id,
        channel: "SHOPIFY",
        salesDate: dt,
        unitsSold: 4,
        logicalRowKey: `DEV:${iso}:NEGCORR05:BLR`,
      });
    }
  }
  await prisma.salesDaily.createMany({ data: salesData, skipDuplicates: true });

  // POs for partial stockout (+8 days arrival, partial qty) & excluded UNCONFIRMED PO
  const poPartial = await prisma.purchaseOrder.upsert({
    where: {
      organizationId_poNumber: { organizationId, poNumber: "DEV-PO-PARTIAL-1" },
    },
    update: {},
    create: {
      organizationId,
      poNumber: "DEV-PO-PARTIAL-1",
      supplierId: supWithLead.id,
      destinationWarehouseId: whBlr.id,
      status: "PARTIALLY_RECEIVED",
      orderDate: dayIso(-5),
      expectedDeliveryDate: dayIso(8),
      confirmedAt: dayIso(-5),
    },
  });
  await prisma.purchaseOrderItem.upsert({
    where: {
      organizationId_purchaseOrderId_skuId: {
        organizationId,
        purchaseOrderId: poPartial.id,
        skuId: skuByCode.get("DEV-PARTIAL-02")!,
      },
    },
    update: { orderedQty: 100, receivedQty: 40, cancelledQty: 10 },
    create: {
      organizationId,
      purchaseOrderId: poPartial.id,
      skuId: skuByCode.get("DEV-PARTIAL-02")!,
      orderedQty: 100,
      receivedQty: 40,
      cancelledQty: 10,
      unitCost: 220,
    },
  });

  const poUnconf = await prisma.purchaseOrder.upsert({
    where: {
      organizationId_poNumber: { organizationId, poNumber: "DEV-PO-UNCONF-1" },
    },
    update: {},
    create: {
      organizationId,
      poNumber: "DEV-PO-UNCONF-1",
      supplierId: supWithLead.id,
      destinationWarehouseId: whBlr.id,
      status: "UNCONFIRMED",
      orderDate: dayIso(-1),
      expectedDeliveryDate: dayIso(4),
    },
  });
  await prisma.purchaseOrderItem.upsert({
    where: {
      organizationId_purchaseOrderId_skuId: {
        organizationId,
        purchaseOrderId: poUnconf.id,
        skuId: skuByCode.get("DEV-PARTIAL-02")!,
      },
    },
    update: { orderedQty: 500 },
    create: {
      organizationId,
      purchaseOrderId: poUnconf.id,
      skuId: skuByCode.get("DEV-PARTIAL-02")!,
      orderedQty: 500,
      unitCost: 220,
    },
  });

  return { whBlr, whMum, skuByCode };
}

/**
 * Seeds the comprehensive Stage 17 Audit Test Organization dataset (strictly blocked in production):
 * - 10 SKUs with varied velocity, excess, stockout, zero-demand, insufficient history & missing cost
 * - 3 Warehouses (BLR-01, MUM-01, DEL-01) with warehouse-specific demand profiles & lanes
 * - 2 Suppliers with distinct lead times & MOQ / order-multiple constraints
 * - 90+ days of daily sales history + multiple snapshots + reserved & damaged stock
 * - Overlapping inventory source (UNICOMMERCE vs AMAZON_FBA_INDIA MIRRORED_POOL) for double-count prevention
 * - Open (UNCONFIRMED), CONFIRMED, DELAYED, and PARTIALLY_RECEIVED POs
 */
export async function seedDevAuditOrganization(
  prisma: PrismaClient,
  env: NodeJS.ProcessEnv = process.env,
  anchorDate: Date = new Date("2026-12-18T10:00:00.000Z"),
  /**
   * Users to enrol in the audit organization. Without at least one member the
   * organization is invisible to every account, because the API resolves the
   * active organization from verified membership only — so the whole audit
   * dataset would be seeded but unreachable.
   */
  memberships: ReadonlyArray<{ userId: string; role: "OWNER" | "ADMIN" | "MANAGER" | "ANALYST" | "VIEWER" }> = [],
) {
  assertSafeDevSeedEnvironment(env);

  const auditOrg = await prisma.organization.upsert({
    where: { slug: "audit-d2c-brand-dev" },
    update: {
      name: "Audit D2C Brand (Dev Only)",
      currencyCode: DEFAULT_CURRENCY_CODE,
      timezone: DEFAULT_TIMEZONE,
      isDemoOrg: true,
      onboardingStep: 6,
      onboardingCompletedAt: anchorDate,
    },
    create: {
      name: "Audit D2C Brand (Dev Only)",
      slug: "audit-d2c-brand-dev",
      currencyCode: DEFAULT_CURRENCY_CODE,
      timezone: DEFAULT_TIMEZONE,
      isDemoOrg: true,
      onboardingStep: 6,
      onboardingCompletedAt: anchorDate,
    },
  });

  const organizationId = auditOrg.id;

  for (const membership of memberships) {
    await prisma.organizationMember.upsert({
      where: {
        organizationId_userId: {
          organizationId,
          userId: membership.userId,
        },
      },
      update: { role: membership.role, isActive: true },
      create: {
        organizationId,
        userId: membership.userId,
        role: membership.role,
        isDefault: false,
        isActive: true,
      },
    });
  }

  const [srcWms, srcAmz] = await Promise.all([
    prisma.sourceSystem.upsert({
      where: { organizationId_code: { organizationId, code: "AUDIT_WMS" } },
      update: {},
      create: {
        organizationId,
        code: "AUDIT_WMS",
        name: "Unicommerce Primary WMS (Dev)",
        type: "UNICOMMERCE",
      },
    }),
    prisma.sourceSystem.upsert({
      where: { organizationId_code: { organizationId, code: "AUDIT_AMAZON" } },
      update: {},
      create: {
        organizationId,
        code: "AUDIT_AMAZON",
        name: "Amazon FBA Overlapping Report (Dev)",
        type: "AMAZON_IN",
      },
    }),
  ]);

  const [whBlr, whMum, whDel] = await Promise.all([
    prisma.warehouse.upsert({
      where: { organizationId_code: { organizationId, code: "BLR-01" } },
      update: {},
      create: {
        organizationId,
        code: "BLR-01",
        name: "Bengaluru Central Hub",
        city: "Bengaluru",
        state: "Karnataka",
      },
    }),
    prisma.warehouse.upsert({
      where: { organizationId_code: { organizationId, code: "MUM-01" } },
      update: {},
      create: {
        organizationId,
        code: "MUM-01",
        name: "Mumbai West FC",
        city: "Mumbai",
        state: "Maharashtra",
      },
    }),
    prisma.warehouse.upsert({
      where: { organizationId_code: { organizationId, code: "DEL-01" } },
      update: {},
      create: {
        organizationId,
        code: "DEL-01",
        name: "Delhi NCR Hub",
        city: "Gurugram",
        state: "Haryana",
      },
    }),
  ]);

  await Promise.all([
    prisma.warehouseTransferLane.upsert({
      where: {
        organizationId_sourceWarehouseId_destinationWarehouseId: {
          organizationId,
          sourceWarehouseId: whBlr.id,
          destinationWarehouseId: whMum.id,
        },
      },
      update: { transitDays: 2, transferCostPerUnit: 12 },
      create: {
        organizationId,
        sourceWarehouseId: whBlr.id,
        destinationWarehouseId: whMum.id,
        transitDays: 2,
        transferCostPerUnit: 12,
      },
    }),
    prisma.warehouseTransferLane.upsert({
      where: {
        organizationId_sourceWarehouseId_destinationWarehouseId: {
          organizationId,
          sourceWarehouseId: whBlr.id,
          destinationWarehouseId: whDel.id,
        },
      },
      update: { transitDays: 4, transferCostPerUnit: 18 },
      create: {
        organizationId,
        sourceWarehouseId: whBlr.id,
        destinationWarehouseId: whDel.id,
        transitDays: 4,
        transferCostPerUnit: 18,
      },
    }),
  ]);

  const [supFast, supLong] = await Promise.all([
    prisma.supplier.upsert({
      where: { organizationId_code: { organizationId, code: "SUP-FAST-01" } },
      update: { defaultLeadTimeDays: 7, defaultMoqUnits: 50 },
      create: {
        organizationId,
        code: "SUP-FAST-01",
        name: "FastFormulations India",
        defaultLeadTimeDays: 7,
        defaultMoqUnits: 50,
      },
    }),
    prisma.supplier.upsert({
      where: { organizationId_code: { organizationId, code: "SUP-LONG-02" } },
      update: { defaultLeadTimeDays: 18, defaultMoqUnits: 100 },
      create: {
        organizationId,
        code: "SUP-LONG-02",
        name: "Botanical Extracts LongLead",
        defaultLeadTimeDays: 18,
        defaultMoqUnits: 100,
      },
    }),
  ]);

  // Ownership rule configuring UNICOMMERCE primary & AMAZON overlapping/mirrored at BLR-01
  await Promise.all([
    prisma.sourceOwnershipRule.upsert({
      where: {
        organizationId_sourceSystemId_datasetType_scopeKey: {
          organizationId,
          sourceSystemId: srcWms.id,
          datasetType: "INVENTORY_SNAPSHOT",
          scopeKey: "BLR-01",
        },
      },
      update: { priority: 10, isPrimary: true },
      create: {
        organizationId,
        sourceSystemId: srcWms.id,
        warehouseId: whBlr.id,
        scopeKey: "BLR-01",
        datasetType: "INVENTORY_SNAPSHOT",
        priority: 10,
        isPrimary: true,
        poolRelationship: "MIRRORED_POOL",
        relatedSourceSystemId: srcAmz.id,
      },
    }),
    prisma.sourceOwnershipRule.upsert({
      where: {
        organizationId_sourceSystemId_datasetType_scopeKey: {
          organizationId,
          sourceSystemId: srcAmz.id,
          datasetType: "INVENTORY_SNAPSHOT",
          scopeKey: "BLR-01",
        },
      },
      update: { priority: 20, isPrimary: false },
      create: {
        organizationId,
        sourceSystemId: srcAmz.id,
        warehouseId: whBlr.id,
        scopeKey: "BLR-01",
        datasetType: "INVENTORY_SNAPSHOT",
        priority: 20,
        isPrimary: false,
        poolRelationship: "MIRRORED_POOL",
        relatedSourceSystemId: srcWms.id,
      },
    }),
  ]);

  const auditSkuDefs = [
    { skuCode: "AUD-SKU-01", name: "Audit Critical Serum 30ml", unitCost: 200, sup: supFast.id, lead: 7, moq: 50, mult: 10 },
    { skuCode: "AUD-SKU-02", name: "Audit High Risk Cleanser", unitCost: 150, sup: supFast.id, lead: 7, moq: 50, mult: 10 },
    { skuCode: "AUD-SKU-03", name: "Audit Excess Hair Oil 200ml", unitCost: 180, sup: supLong.id, lead: 18, moq: 100, mult: 25 },
    { skuCode: "AUD-SKU-04", name: "Audit Transfer Candidate Mist", unitCost: 120, sup: supFast.id, lead: 7, moq: 50, mult: 10 },
    { skuCode: "AUD-SKU-05", name: "Audit Partial PO Toner", unitCost: 160, sup: supLong.id, lead: 18, moq: 100, mult: 25 },
    { skuCode: "AUD-SKU-06", name: "Audit Delayed PO Gel", unitCost: 140, sup: supLong.id, lead: 18, moq: 100, mult: 25 },
    { skuCode: "AUD-SKU-07", name: "Audit Non-Moving Balm", unitCost: 110, sup: supFast.id, lead: 7, moq: 50, mult: 10 },
    { skuCode: "AUD-SKU-08", name: "Audit Insufficient History Scrub", unitCost: 190, sup: supFast.id, lead: 7, moq: 50, mult: 10 },
    { skuCode: "AUD-SKU-09", name: "Audit Missing Cost Lotion", unitCost: null, sup: supFast.id, lead: 7, moq: 50, mult: 10 },
    { skuCode: "AUD-SKU-10", name: "Audit Returns & Reserved Cream", unitCost: 250, sup: supLong.id, lead: 18, moq: 100, mult: 25 },
  ];

  const auditSkuIds = new Map<string, string>();
  for (const s of auditSkuDefs) {
    const sku = await prisma.sKU.upsert({
      where: { organizationId_skuCode: { organizationId, skuCode: s.skuCode } },
      update: { unitCost: s.unitCost },
      create: {
        organizationId,
        skuCode: s.skuCode,
        name: s.name,
        unitCost: s.unitCost,
        safetyStockDays: 7,
      },
    });
    auditSkuIds.set(s.skuCode, sku.id);
    await prisma.supplierSKU.upsert({
      where: {
        organizationId_supplierId_skuId: {
          organizationId,
          supplierId: s.sup,
          skuId: sku.id,
        },
      },
      update: {
        unitCost: s.unitCost,
        leadTimeDays: s.lead,
        moqUnits: s.moq,
        orderMultiple: s.mult,
        isPrimary: true,
      },
      create: {
        organizationId,
        supplierId: s.sup,
        skuId: sku.id,
        unitCost: s.unitCost,
        leadTimeDays: s.lead,
        moqUnits: s.moq,
        orderMultiple: s.mult,
        isPrimary: true,
      },
    });
  }

  const dayIso = (offsetDays: number) => {
    const d = new Date(anchorDate);
    d.setUTCDate(d.getUTCDate() + offsetDays);
    return d;
  };

  // Multiple snapshots across T-15d and T-1d plus overlapping Amazon FBA snapshot on BLR-01
  const [snapOld, snapWms, snapAmzOverlap] = await Promise.all([
    prisma.inventorySnapshot.upsert({
      where: {
        organizationId_logicalSnapshotKey: {
          organizationId,
          logicalSnapshotKey: "AUDIT:T15_WMS",
        },
      },
      update: {},
      create: {
        organizationId,
        warehouseId: whBlr.id,
        sourceSystemId: srcWms.id,
        snapshotAt: dayIso(-15),
        logicalSnapshotKey: "AUDIT:T15_WMS",
      },
    }),
    prisma.inventorySnapshot.upsert({
      where: {
        organizationId_logicalSnapshotKey: {
          organizationId,
          logicalSnapshotKey: "AUDIT:T1_WMS",
        },
      },
      update: {},
      create: {
        organizationId,
        warehouseId: whBlr.id,
        sourceSystemId: srcWms.id,
        snapshotAt: dayIso(-1),
        logicalSnapshotKey: "AUDIT:T1_WMS",
      },
    }),
    prisma.inventorySnapshot.upsert({
      where: {
        organizationId_logicalSnapshotKey: {
          organizationId,
          logicalSnapshotKey: "AUDIT:T1_AMZ_OVERLAP",
        },
      },
      update: {},
      create: {
        organizationId,
        warehouseId: whBlr.id,
        sourceSystemId: srcAmz.id,
        snapshotAt: dayIso(-1),
        logicalSnapshotKey: "AUDIT:T1_AMZ_OVERLAP",
      },
    }),
  ]);

  await prisma.inventorySnapshotItem.createMany({
    data: [
      {
        organizationId,
        snapshotId: snapOld.id,
        skuId: auditSkuIds.get("AUD-SKU-01")!,
        warehouseId: whBlr.id,
        onHandQty: 120,
        reservedQty: 10,
        damagedQty: 5,
      },
      // Overlapping source reporting identical pool at BLR-01 (must not double count)
      {
        organizationId,
        snapshotId: snapAmzOverlap.id,
        skuId: auditSkuIds.get("AUD-SKU-01")!,
        warehouseId: whBlr.id,
        onHandQty: 40,
        reservedQty: 10,
        damagedQty: 5,
      },
      {
        organizationId,
        snapshotId: snapWms.id,
        skuId: auditSkuIds.get("AUD-SKU-01")!,
        warehouseId: whBlr.id,
        onHandQty: 40,
        reservedQty: 10,
        damagedQty: 5,
      },
      {
        organizationId,
        snapshotId: snapWms.id,
        skuId: auditSkuIds.get("AUD-SKU-02")!,
        warehouseId: whMum.id,
        onHandQty: 90,
        reservedQty: 10,
        damagedQty: 0,
      },
      {
        organizationId,
        snapshotId: snapWms.id,
        skuId: auditSkuIds.get("AUD-SKU-03")!,
        warehouseId: whBlr.id,
        onHandQty: 900,
        reservedQty: 20,
        damagedQty: 10,
      },
      {
        organizationId,
        snapshotId: snapWms.id,
        skuId: auditSkuIds.get("AUD-SKU-04")!,
        warehouseId: whBlr.id,
        onHandQty: 400,
        reservedQty: 0,
        damagedQty: 0,
      },
      {
        organizationId,
        snapshotId: snapWms.id,
        skuId: auditSkuIds.get("AUD-SKU-04")!,
        warehouseId: whMum.id,
        onHandQty: 15,
        reservedQty: 5,
        damagedQty: 0,
      },
      {
        organizationId,
        snapshotId: snapWms.id,
        skuId: auditSkuIds.get("AUD-SKU-05")!,
        warehouseId: whDel.id,
        onHandQty: 60,
        reservedQty: 10,
        damagedQty: 0,
      },
      {
        organizationId,
        snapshotId: snapWms.id,
        skuId: auditSkuIds.get("AUD-SKU-06")!,
        warehouseId: whDel.id,
        onHandQty: 50,
        reservedQty: 0,
        damagedQty: 0,
      },
      {
        organizationId,
        snapshotId: snapWms.id,
        skuId: auditSkuIds.get("AUD-SKU-07")!,
        warehouseId: whDel.id,
        onHandQty: 200,
        reservedQty: 0,
        damagedQty: 5,
      },
      {
        organizationId,
        snapshotId: snapWms.id,
        skuId: auditSkuIds.get("AUD-SKU-08")!,
        warehouseId: whBlr.id,
        onHandQty: 80,
        reservedQty: 0,
        damagedQty: 0,
      },
      {
        organizationId,
        snapshotId: snapWms.id,
        skuId: auditSkuIds.get("AUD-SKU-09")!,
        warehouseId: whMum.id,
        onHandQty: 150,
        reservedQty: 0,
        damagedQty: 0,
      },
      {
        organizationId,
        snapshotId: snapWms.id,
        skuId: auditSkuIds.get("AUD-SKU-10")!,
        warehouseId: whBlr.id,
        onHandQty: 100,
        reservedQty: 25,
        damagedQty: 5,
      },
    ],
    skipDuplicates: true,
  });

  // 90+ days sales history with distinct warehouse demand patterns
  const auditSales: Array<{
    organizationId: string;
    skuId: string;
    warehouseId: string;
    sourceSystemId: string;
    channel: string;
    salesDate: Date;
    unitsSold: number;
    logicalRowKey: string;
  }> = [];

  for (let i = 0; i < 95; i++) {
    const dt = dayIso(-i);
    const iso = dt.toISOString().slice(0, 10);
    auditSales.push(
      { organizationId, skuId: auditSkuIds.get("AUD-SKU-01")!, warehouseId: whBlr.id, sourceSystemId: srcWms.id, channel: "AMAZON", salesDate: dt, unitsSold: 12, logicalRowKey: `AUD:${iso}:01:BLR` },
      { organizationId, skuId: auditSkuIds.get("AUD-SKU-02")!, warehouseId: whMum.id, sourceSystemId: srcWms.id, channel: "SHOPIFY", salesDate: dt, unitsSold: 8, logicalRowKey: `AUD:${iso}:02:MUM` },
      { organizationId, skuId: auditSkuIds.get("AUD-SKU-03")!, warehouseId: whBlr.id, sourceSystemId: srcWms.id, channel: "WEBSITE", salesDate: dt, unitsSold: 2, logicalRowKey: `AUD:${iso}:03:BLR` },
      { organizationId, skuId: auditSkuIds.get("AUD-SKU-04")!, warehouseId: whBlr.id, sourceSystemId: srcWms.id, channel: "SHOPIFY", salesDate: dt, unitsSold: 2, logicalRowKey: `AUD:${iso}:04:BLR` },
      { organizationId, skuId: auditSkuIds.get("AUD-SKU-04")!, warehouseId: whMum.id, sourceSystemId: srcWms.id, channel: "AMAZON", salesDate: dt, unitsSold: 10, logicalRowKey: `AUD:${iso}:04:MUM` },
      { organizationId, skuId: auditSkuIds.get("AUD-SKU-05")!, warehouseId: whDel.id, sourceSystemId: srcWms.id, channel: "FLIPKART", salesDate: dt, unitsSold: 5, logicalRowKey: `AUD:${iso}:05:DEL` },
      { organizationId, skuId: auditSkuIds.get("AUD-SKU-06")!, warehouseId: whDel.id, sourceSystemId: srcWms.id, channel: "AMAZON", salesDate: dt, unitsSold: 6, logicalRowKey: `AUD:${iso}:06:DEL` },
      { organizationId, skuId: auditSkuIds.get("AUD-SKU-07")!, warehouseId: whDel.id, sourceSystemId: srcWms.id, channel: "SHOPIFY", salesDate: dt, unitsSold: 0, logicalRowKey: `AUD:${iso}:07:DEL` },
      { organizationId, skuId: auditSkuIds.get("AUD-SKU-09")!, warehouseId: whMum.id, sourceSystemId: srcWms.id, channel: "SHOPIFY", salesDate: dt, unitsSold: 2, logicalRowKey: `AUD:${iso}:09:MUM` },
      { organizationId, skuId: auditSkuIds.get("AUD-SKU-10")!, warehouseId: whBlr.id, sourceSystemId: srcWms.id, channel: "WEBSITE", salesDate: dt, unitsSold: 7, logicalRowKey: `AUD:${iso}:10:BLR` },
    );
    if (i < 4) {
      auditSales.push({
        organizationId,
        skuId: auditSkuIds.get("AUD-SKU-08")!,
        warehouseId: whBlr.id,
        sourceSystemId: srcWms.id,
        channel: "SHOPIFY",
        salesDate: dt,
        unitsSold: 4,
        logicalRowKey: `AUD:${iso}:08:BLR`,
      });
    }
  }
  await prisma.salesDaily.createMany({ data: auditSales, skipDuplicates: true });

  // Open (UNCONFIRMED), CONFIRMED, DELAYED, and PARTIALLY_RECEIVED POs
  const poDefs = [
    { poNumber: "AUD-PO-OPEN-1", sup: supFast.id, wh: whMum.id, status: "UNCONFIRMED" as const, expected: dayIso(5), sku: "AUD-SKU-02", ord: 100, rec: 0 },
    { poNumber: "AUD-PO-CONF-2", sup: supFast.id, wh: whBlr.id, status: "CONFIRMED" as const, expected: dayIso(4), sku: "AUD-SKU-01", ord: 150, rec: 0 },
    { poNumber: "AUD-PO-DELAY-3", sup: supLong.id, wh: whDel.id, status: "CONFIRMED" as const, expected: dayIso(-4), sku: "AUD-SKU-06", ord: 125, rec: 0 },
    { poNumber: "AUD-PO-PART-4", sup: supLong.id, wh: whDel.id, status: "PARTIALLY_RECEIVED" as const, expected: dayIso(3), sku: "AUD-SKU-05", ord: 100, rec: 40 },
  ];
  for (const p of poDefs) {
    const poRow = await prisma.purchaseOrder.upsert({
      where: { organizationId_poNumber: { organizationId, poNumber: p.poNumber } },
      update: {},
      create: {
        organizationId,
        poNumber: p.poNumber,
        supplierId: p.sup,
        destinationWarehouseId: p.wh,
        status: p.status,
        orderDate: dayIso(-10),
        expectedDeliveryDate: p.expected,
        confirmedAt: p.status === "UNCONFIRMED" ? null : dayIso(-9),
      },
    });
    await prisma.purchaseOrderItem.upsert({
      where: {
        organizationId_purchaseOrderId_skuId: {
          organizationId,
          purchaseOrderId: poRow.id,
          skuId: auditSkuIds.get(p.sku)!,
        },
      },
      update: {},
      create: {
        organizationId,
        purchaseOrderId: poRow.id,
        skuId: auditSkuIds.get(p.sku)!,
        orderedQty: p.ord,
        receivedQty: p.rec,
      },
    });
  }

  return {
    auditOrg,
    warehouses: [whBlr, whMum, whDel],
    suppliers: [supFast, supLong],
    auditSkuIds,
  };
}

async function main(): Promise<void> {
  assertSafeDevSeedEnvironment();
  const prisma = createPrismaClient();
  try {
    const result = await runDevSeed(prisma);
    await seedDevInventoryScenarios(prisma, result.primaryOrg.id);
    await seedDevAuditOrganization(prisma, process.env, undefined, [
      { userId: result.ownerUser.id, role: "OWNER" },
      { userId: result.viewerUser.id, role: "VIEWER" },
    ]);
    console.log(
      `[db:seed] Seeded dev orgs (${result.primaryOrg.slug}, ${result.secondaryOrg.slug}, audit-d2c-brand-dev), dev users (${result.ownerUser.email}, ${result.viewerUser.email}), Stage 7 inventory scenarios, and full Stage 17 10-SKU/3-WH audit dataset.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

const isEntryPoint =
  process.argv[1] !== undefined &&
  path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isEntryPoint) {
  main().catch((error: unknown) => {
    console.error("[db:seed] Failed:", error);
    process.exit(1);
  });
}
