import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import type { AuthenticatedContext } from "../auth/auth.types.js";
import { CatalogService } from "../catalog/catalog.service.js";
import { OnboardingService } from "../onboarding/onboarding.service.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { SuppliersService } from "../suppliers/suppliers.service.js";
import { WarehousesService } from "../warehouses/warehouses.service.js";

const AUTH_CTX: AuthenticatedContext = {
  userId: "user-1",
  email: "owner@brand.in",
  fullName: "Owner",
  sessionId: "sess-1",
  organizationId: "org-a",
  role: "OWNER",
  memberId: "mem-1",
};

const META = { ipAddress: "127.0.0.1", userAgent: "vitest" };

describe("Stage 3/4 Onboarding & Master Data services", () => {
  it("prevents duplicate SKU codes within the same organization", async () => {
    const prismaMock = {
      sKU: {
        findUnique: vi.fn().mockResolvedValue({ id: "existing-sku" }),
      },
    };

    const service = new CatalogService({
      getClient: () => prismaMock,
    } as unknown as PrismaService);

    await expect(
      service.createSku(
        AUTH_CTX,
        { skuCode: "SERUM-30ML", name: "Vitamin C Serum" },
        META,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("blocks updating a product belonging to a different organization", async () => {
    const prismaMock = {
      product: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    };

    const service = new CatalogService({
      getClient: () => prismaMock,
    } as unknown as PrismaService);

    await expect(
      service.updateProduct(AUTH_CTX, "prod-org-b", { name: "Hijack" }, META),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("rejects invalid warehouse timezone overrides", async () => {
    const service = new WarehousesService({
      getClient: () => ({}),
    } as unknown as PrismaService);

    await expect(
      service.createWarehouse(
        AUTH_CTX,
        {
          code: "BLR-01",
          name: "Bengaluru FC",
          timezone: "Mars/Olympus_Mons",
        },
        META,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects mapping a SKU from another organization onto a supplier", async () => {
    const prismaMock = {
      supplier: { findFirst: vi.fn().mockResolvedValue({ id: "sup-a" }) },
      sKU: { findFirst: vi.fn().mockResolvedValue(null) },
    };

    const service = new SuppliersService({
      getClient: () => prismaMock,
    } as unknown as PrismaService);

    await expect(
      service.upsertSupplierSku(
        AUTH_CTX,
        "sup-a",
        { skuId: "sku-from-org-b", leadTimeDays: 12 },
        META,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("requires business name and industry before completing onboarding", async () => {
    const prismaMock = {
      organization: {
        findUnique: vi.fn().mockResolvedValue({
          id: "org-a",
          name: "Alpha Brand",
          industry: null,
          timezone: "Asia/Kolkata",
          currencyCode: "INR",
          salesChannelsJson: [],
          onboardingStateJson: {},
        }),
      },
    };

    const service = new OnboardingService({
      getClient: () => prismaMock,
    } as unknown as PrismaService);

    await expect(
      service.completeOnboarding(AUTH_CTX, { onboardingStep: 6 }, META),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
