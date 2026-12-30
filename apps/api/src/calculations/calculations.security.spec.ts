import "reflect-metadata";
import { NotFoundException } from "@nestjs/common";
import type { OrgRole } from "@aii/shared";
import { describe, expect, it, vi } from "vitest";
import { ROLES_KEY } from "../auth/auth.decorators.js";
import type { AuthenticatedContext } from "../auth/auth.types.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { CalculationsController } from "./calculations.controller.js";
import { CalculationsService } from "./calculations.service.js";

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

describe("CalculationsService & Controller tenant isolation & RBAC", () => {
  it("rejects triggering calculation runs for cross-tenant SKU or warehouse filters", async () => {
    const prismaMock = {
      sKU: { findFirst: vi.fn().mockResolvedValue(null) },
      warehouse: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const service = new CalculationsService({
      getClient: () => prismaMock,
    } as unknown as PrismaService);

    await expect(
      service.runCalculations(
        AUTH_CTX,
        { skuId: "00000000-0000-4000-8000-000000000099", processSync: true },
        META,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      service.runCalculations(
        AUTH_CTX,
        {
          warehouseId: "00000000-0000-4000-8000-000000000088",
          processSync: true,
        },
        META,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("scopes listRuns and listResults strictly to authContext.organizationId", async () => {
    const runCountMock = vi.fn().mockResolvedValue(0);
    const runFindMock = vi.fn().mockResolvedValue([]);
    const resCountMock = vi.fn().mockResolvedValue(0);
    const resFindMock = vi.fn().mockResolvedValue([]);

    const prismaMock = {
      calculationRun: { count: runCountMock, findMany: runFindMock },
      inventoryCalculationResult: { count: resCountMock, findMany: resFindMock },
    };
    const service = new CalculationsService({
      getClient: () => prismaMock,
    } as unknown as PrismaService);

    await service.listRuns(AUTH_CTX, 1, 10);
    expect(runCountMock).toHaveBeenCalledWith({
      where: { organizationId: "org-a" },
    });

    await service.listResults(AUTH_CTX, {});
    expect(resCountMock).toHaveBeenCalledWith({
      where: { organizationId: "org-a" },
    });
  });

  it("enforces OWNER, ADMIN, or MANAGER role metadata on POST /calculations/run", () => {
    const runRoles = Reflect.getMetadata(
      ROLES_KEY,
      CalculationsController.prototype.runCalculations,
    ) as OrgRole[] | undefined;
    expect(runRoles).toEqual(["OWNER", "ADMIN", "MANAGER"]);

    const listRoles = Reflect.getMetadata(
      ROLES_KEY,
      CalculationsController.prototype.listResults,
    ) as OrgRole[] | undefined;
    expect(listRoles).toBeUndefined();
  });
});
