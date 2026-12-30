import { BadRequestException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../prisma/prisma.service.js";
import { PublicInquiriesService } from "./public-inquiries.service.js";

describe("PublicInquiriesService", () => {
  it("persists valid contact inquiry submissions", async () => {
    const create = vi.fn().mockResolvedValue({
      id: "40000000-0000-0000-0000-000000000001",
      type: "CONTACT",
      status: "NEW",
      createdAt: new Date("2026-12-17T10:00:00.000Z"),
    });

    const service = new PublicInquiriesService({
      getClient: () => ({ publicInquiry: { create } }),
    } as unknown as PrismaService);

    const res = await service.submitContact(
      {
        fullName: "Ananya Verma",
        workEmail: "Ananya@KayaBrand.in",
        companyName: "Kaya Brand",
        message: "Looking to reconcile three warehouses and Shopify CSV exports.",
      },
      { ipAddress: "127.0.0.1", userAgent: "vitest" },
    );

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: "CONTACT",
          workEmail: "ananya@kayabrand.in",
          sourcePath: "/contact",
        }),
      }),
    );
    expect(res.type).toBe("CONTACT");
    expect(res.status).toBe("NEW");
  });

  it("persists valid demo request submissions", async () => {
    const create = vi.fn().mockResolvedValue({
      id: "40000000-0000-0000-0000-000000000002",
      type: "DEMO_REQUEST",
      status: "NEW",
      createdAt: new Date("2026-12-17T10:05:00.000Z"),
    });

    const service = new PublicInquiriesService({
      getClient: () => ({ publicInquiry: { create } }),
    } as unknown as PrismaService);

    const res = await service.submitDemoRequest(
      {
        fullName: "Rohan Mehta",
        workEmail: "rohan@d2cops.in",
        companyName: "Veda Essentials",
        warehouseBand: "2-5",
        skuBand: "250-1,000",
        primaryChallenge: "Frequent Mumbai warehouse stockouts during sale peaks.",
      },
      { ipAddress: "127.0.0.1", userAgent: "vitest" },
    );

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: "DEMO_REQUEST",
          warehouseBand: "2-5",
          skuBand: "250-1,000",
          sourcePath: "/book-demo",
        }),
      }),
    );
    expect(res.type).toBe("DEMO_REQUEST");
  });

  it("rejects submissions when honeypot field is populated", async () => {
    const create = vi.fn();
    const service = new PublicInquiriesService({
      getClient: () => ({ publicInquiry: { create } }),
    } as unknown as PrismaService);

    await expect(
      service.submitContact(
        {
          fullName: "Bot User",
          workEmail: "bot@spam.example",
          companyName: "Spam Co",
          message: "Automated spam submission message body.",
          website: "https://spam.example",
        },
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(create).not.toHaveBeenCalled();
  });
});
