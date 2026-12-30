import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "./index.js";
import {
  assertSafeDevSeedEnvironment,
  DEV_OWNER_EMAIL,
  DEV_SEED_ORG_PRIMARY_SLUG,
  DEV_SEED_ORG_SECONDARY_SLUG,
  DEV_VIEWER_EMAIL,
  runDevSeed,
} from "./seed.js";

describe("development seed safety", () => {
  it("throws when NODE_ENV is production", () => {
    expect(() =>
      assertSafeDevSeedEnvironment({ NODE_ENV: "production" }),
    ).toThrow(/NODE_ENV=production/);
  });

  it("upserts clearly marked dev organizations and multi-tenant role memberships", async () => {
    const orgUpsert = vi
      .fn()
      .mockResolvedValueOnce({
        id: "10000000-0000-0000-0000-000000000001",
        slug: DEV_SEED_ORG_PRIMARY_SLUG,
        isDemoOrg: true,
      })
      .mockResolvedValueOnce({
        id: "10000000-0000-0000-0000-000000000002",
        slug: DEV_SEED_ORG_SECONDARY_SLUG,
        isDemoOrg: true,
      });

    const userUpsert = vi
      .fn()
      .mockResolvedValueOnce({
        id: "20000000-0000-0000-0000-000000000001",
        email: DEV_OWNER_EMAIL,
      })
      .mockResolvedValueOnce({
        id: "20000000-0000-0000-0000-000000000002",
        email: DEV_VIEWER_EMAIL,
      });

    const memberUpsert = vi.fn().mockResolvedValue({});

    const mockPrisma = {
      organization: { upsert: orgUpsert },
      user: { upsert: userUpsert },
      organizationMember: { upsert: memberUpsert },
    } as unknown as Pick<
      PrismaClient,
      "organization" | "user" | "organizationMember"
    >;

    const result = await runDevSeed(mockPrisma, { NODE_ENV: "development" });

    expect(result.primaryOrg.isDemoOrg).toBe(true);
    expect(result.secondaryOrg.isDemoOrg).toBe(true);
    expect(orgUpsert).toHaveBeenCalledTimes(2);
    expect(userUpsert).toHaveBeenCalledTimes(2);
    expect(memberUpsert).toHaveBeenCalledTimes(3);
  });
});
