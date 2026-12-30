import { describe, expect, it } from "vitest";
import {
  generateOpaqueToken,
  hashPassword,
  hashTokenSha256,
  slugifyOrganizationName,
  timingSafeEqualStrings,
  verifyPassword,
} from "./crypto.util.js";

describe("crypto.util", () => {
  it("hashes and verifies passwords using Argon2id", async () => {
    const hashed = await hashPassword("StrongPass!2026");

    expect(hashed.startsWith("$argon2id$")).toBe(true);
    await expect(verifyPassword(hashed, "StrongPass!2026")).resolves.toBe(true);
    await expect(verifyPassword(hashed, "WrongPassword")).resolves.toBe(false);
    await expect(verifyPassword("malformed-hash", "StrongPass!2026")).resolves.toBe(
      false,
    );
  });

  it("produces deterministic SHA-256 digests and timing-safe comparisons", () => {
    const token = generateOpaqueToken(32);
    expect(token.length).toBeGreaterThan(30);
    expect(hashTokenSha256(token)).toBe(hashTokenSha256(token));
    expect(timingSafeEqualStrings("abc", "abc")).toBe(true);
    expect(timingSafeEqualStrings("abc", "abd")).toBe(false);
    expect(timingSafeEqualStrings("abc", "abcd")).toBe(false);
  });

  it("slugifies organization names cleanly", () => {
    expect(slugifyOrganizationName("Kaya Botanics Pvt. Ltd.")).toBe(
      "kaya-botanics-pvt-ltd",
    );
    expect(slugifyOrganizationName("   ")).toBe("organization");
  });
});
