import "reflect-metadata";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import type { OrgRole } from "@aii/shared";
import { describe, expect, it, vi } from "vitest";
import { ROLES_KEY } from "../auth/auth.decorators.js";
import type { AuthenticatedContext } from "../auth/auth.types.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { ReconciliationController } from "./reconciliation.controller.js";
import { ReconciliationService } from "./reconciliation.service.js";

const AUTH_CTX: AuthenticatedContext = {
  userId: "user-1",
  email: "manager@brand.in",
  fullName: "Manager",
  sessionId: "sess-1",
  organizationId: "org-a",
  role: "MANAGER",
  memberId: "mem-1",
};

const META = { ipAddress: "127.0.0.1", userAgent: "vitest" };

describe("ReconciliationService & Controller tenant security & validation", () => {
  it("blocks confirming a SKU alias without a canonical internal SKU or cross-org SKU", async () => {
    const prismaMock = {
      sKU: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const service = new ReconciliationService({
      getClient: () => prismaMock,
    } as unknown as PrismaService);

    await expect(
      service.createSkuAlias(
        AUTH_CTX,
        {
          externalCode: "AMZ-1",
          status: "CONFIRMED",
        },
        META,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.createSkuAlias(
        AUTH_CTX,
        {
          skuId: "00000000-0000-4000-8000-000000000099",
          externalCode: "AMZ-1",
          status: "CONFIRMED",
        },
        META,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("rejects invalid timezones and self-referencing pool relationships on source rules", async () => {
    const prismaMock = {
      sourceSystem: { findFirst: vi.fn().mockResolvedValue({ id: "src-1" }) },
    };
    const service = new ReconciliationService({
      getClient: () => prismaMock,
    } as unknown as PrismaService);

    await expect(
      service.upsertSourceRule(
        AUTH_CTX,
        {
          sourceSystemId: "src-1",
          datasetType: "INVENTORY_SNAPSHOT",
          priority: 10,
          isPrimary: true,
          reportGranularity: "FULL_SNAPSHOT",
          quantityFieldMeaning: "STANDARD_BUCKETS",
          snapshotTimezone: "Mars/Olympus_Mons",
          dateInterpretation: "EXACT_TIMESTAMP",
          includesReservedQty: true,
          includesBlockedQty: true,
          includesDamagedQty: false,
          includesInTransitQty: false,
          poolRelationship: "OVERLAPPING_POOL",
        },
        META,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.upsertSourceRule(
        AUTH_CTX,
        {
          sourceSystemId: "src-1",
          relatedSourceSystemId: "src-1",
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
          poolRelationship: "MIRRORED_POOL",
        },
        META,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects conflict resolution referencing non-candidate snapshots or missing manual override qty", async () => {
    const prismaMock = {
      reconciliationConflict: {
        findFirst: vi.fn().mockResolvedValue({
          id: "conf-1",
          organizationId: "org-a",
          skuId: "sku-1",
          warehouseId: "wh-1",
          sku: { skuCode: "SERUM", name: "Serum" },
          warehouse: { code: "BLR-01", name: "Bengaluru" },
          candidatesJson: [
            {
              snapshotId: "snap-u",
              sourceSystemId: "src-u",
              sourceSystemCode: "UNICOMMERCE",
              sourceSystemName: "Unicommerce",
              effectiveSnapshotAt: "2026-12-17T08:00:00.000Z",
              interpretedAvailableQty: 90,
            },
          ],
        }),
      },
    };
    const service = new ReconciliationService({
      getClient: () => prismaMock,
    } as unknown as PrismaService);

    await expect(
      service.resolveConflict(
        AUTH_CTX,
        "conf-1",
        {
          action: "SELECT_SOURCE",
          selectedSnapshotId: "snap-forged",
          reason: "Verified count",
        },
        META,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.resolveConflict(
        AUTH_CTX,
        "conf-1",
        {
          action: "MANUAL_OVERRIDE",
          reason: "Cycle count",
        },
        META,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("requires OWNER, ADMIN, or MANAGER role metadata on every mutating reconciliation endpoint", () => {
    const mutatingHandlers: Array<keyof ReconciliationController> = [
      "createSource",
      "createSkuAlias",
      "updateSkuAlias",
      "suggestSkuCandidates",
      "createWarehouseAlias",
      "updateWarehouseAlias",
      "upsertSourceRule",
      "deactivateSourceRule",
      "runReconciliation",
      "reprocessImport",
      "resolveConflict",
    ];

    for (const methodName of mutatingHandlers) {
      const roles = Reflect.getMetadata(
        ROLES_KEY,
        ReconciliationController.prototype[methodName],
      ) as OrgRole[] | undefined;
      expect(roles).toEqual(["OWNER", "ADMIN", "MANAGER"]);
    }
  });
});
