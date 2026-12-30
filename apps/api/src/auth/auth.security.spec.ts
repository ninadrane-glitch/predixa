import {
  type ExecutionContext,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { describe, expect, it, vi } from "vitest";
import { OrganizationsService } from "../organizations/organizations.service.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { JwtTenantGuard } from "./auth.guard.js";
import { AuthService } from "./auth.service.js";
import type { RequestWithAuth } from "./auth.types.js";
import { hashTokenSha256 } from "./crypto.util.js";
import { CsrfGuard } from "./csrf.guard.js";
import { RolesGuard } from "./roles.guard.js";

function createMockContext(
  request: Partial<RequestWithAuth>,
): ExecutionContext {
  return {
    getHandler: () => (() => undefined),
    getClass: () => class DummyController {},
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe("Stage 1 security guards & tenant isolation", () => {
  describe("CsrfGuard", () => {
    it("allows GET requests without CSRF header", () => {
      const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) };
      const guard = new CsrfGuard(reflector as unknown as Reflector);

      expect(guard.canActivate(createMockContext({ method: "GET", headers: {} }))).toBe(
        true,
      );
    });

    it("rejects cookie-authenticated POST without matching X-CSRF-Token", () => {
      const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) };
      const guard = new CsrfGuard(reflector as unknown as Reflector);

      expect(() =>
        guard.canActivate(
          createMockContext({
            method: "POST",
            cookies: { aii_access: "jwt-cookie", aii_csrf: "expected-csrf" },
            headers: { "x-csrf-token": "wrong-csrf" },
          }),
        ),
      ).toThrow(ForbiddenException);
    });

    it("allows cookie-authenticated POST when CSRF cookie and header match", () => {
      const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) };
      const guard = new CsrfGuard(reflector as unknown as Reflector);

      expect(
        guard.canActivate(
          createMockContext({
            method: "POST",
            cookies: { aii_access: "jwt-cookie", aii_csrf: "valid-csrf-123" },
            headers: { "x-csrf-token": "valid-csrf-123" },
          }),
        ),
      ).toBe(true);
    });
  });

  describe("JwtTenantGuard", () => {
    it("derives organizationId strictly from DB membership and ignores client-spoofed organizationId", async () => {
      const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) };
      const jwtService = {
        verifyAsync: vi.fn().mockResolvedValue({
          sub: "user-1",
          sid: "session-1",
          orgId: "org-real",
          tv: 1,
        }),
      };

      const prismaMock = {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: "user-1",
            email: "owner@brand.in",
            fullName: "Owner",
            isActive: true,
            tokenVersion: 1,
          }),
        },
        refreshTokenSession: {
          findUnique: vi.fn().mockResolvedValue({
            id: "session-1",
            userId: "user-1",
            activeOrganizationId: "org-real",
            revokedAt: null,
            expiresAt: new Date(Date.now() + 60_000),
          }),
        },
        organizationMember: {
          findUnique: vi.fn().mockResolvedValue({
            id: "member-1",
            organizationId: "org-real",
            role: "OWNER",
            isActive: true,
          }),
        },
      };

      const guard = new JwtTenantGuard(
        reflector as unknown as Reflector,
        jwtService as unknown as JwtService,
        { getClient: () => prismaMock } as unknown as PrismaService,
      );

      const req: Partial<RequestWithAuth> = {
        cookies: { aii_access: "valid-token" },
        headers: { "x-organization-id": "org-spoofed" },
        query: { organizationId: "org-spoofed" },
        body: { organizationId: "org-spoofed" },
      };

      await expect(guard.canActivate(createMockContext(req))).resolves.toBe(
        true,
      );
      expect(req.authContext?.organizationId).toBe("org-real");
      expect(req.authContext?.role).toBe("OWNER");
    });

    it("rejects access if active membership no longer exists in DB", async () => {
      const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) };
      const jwtService = {
        verifyAsync: vi.fn().mockResolvedValue({
          sub: "user-1",
          sid: "session-1",
          orgId: "org-removed",
          tv: 1,
        }),
      };

      const prismaMock = {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: "user-1",
            email: "u@brand.in",
            fullName: "User",
            isActive: true,
            tokenVersion: 1,
          }),
        },
        refreshTokenSession: {
          findUnique: vi.fn().mockResolvedValue({
            id: "session-1",
            userId: "user-1",
            activeOrganizationId: "org-removed",
            revokedAt: null,
            expiresAt: new Date(Date.now() + 60_000),
          }),
        },
        organizationMember: {
          findUnique: vi.fn().mockResolvedValue(null),
        },
      };

      const guard = new JwtTenantGuard(
        reflector as unknown as Reflector,
        jwtService as unknown as JwtService,
        { getClient: () => prismaMock } as unknown as PrismaService,
      );

      await expect(
        guard.canActivate(
          createMockContext({
            cookies: { aii_access: "valid-token" },
            headers: {},
          }),
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });

  describe("RolesGuard", () => {
    it("enforces Owner/Admin/Manager/Analyst/Viewer permissions", () => {
      const reflector = {
        getAllAndOverride: vi.fn().mockReturnValue(["OWNER", "ADMIN"]),
      };
      const guard = new RolesGuard(reflector as unknown as Reflector);

      expect(
        guard.canActivate(
          createMockContext({
            authContext: {
              userId: "u1",
              email: "a@b.com",
              fullName: "Admin",
              sessionId: "s1",
              organizationId: "o1",
              role: "ADMIN",
              memberId: "m1",
            },
          }),
        ),
      ).toBe(true);

      for (const role of ["MANAGER", "ANALYST", "VIEWER"] as const) {
        expect(() =>
          guard.canActivate(
            createMockContext({
              authContext: {
                userId: "u1",
                email: "a@b.com",
                fullName: "User",
                sessionId: "s1",
                organizationId: "o1",
                role,
                memberId: "m1",
              },
            }),
          ),
        ).toThrow(ForbiddenException);
      }
    });
  });

  describe("AuthService refresh token reuse detection", () => {
    it("revokes entire token family if a previously revoked refresh token is reused", async () => {
      const updateMany = vi.fn().mockResolvedValue({ count: 2 });
      const auditCreate = vi.fn().mockResolvedValue({});
      const rawToken = "reused-refresh-token";

      const prismaMock = {
        refreshTokenSession: {
          findUnique: vi.fn().mockResolvedValue({
            id: "sess-old",
            userId: "user-1",
            activeOrganizationId: "org-1",
            familyId: "fam-123",
            tokenHash: hashTokenSha256(rawToken),
            revokedAt: new Date(Date.now() - 10_000),
            expiresAt: new Date(Date.now() + 60_000),
            user: { id: "user-1", isActive: true, memberships: [] },
          }),
        },
        $transaction: vi.fn(
          async (
            cb: (tx: {
              refreshTokenSession: { updateMany: typeof updateMany };
              auditLog: { create: typeof auditCreate };
            }) => Promise<unknown>,
          ) => cb({ refreshTokenSession: { updateMany }, auditLog: { create: auditCreate } }),
        ),
      };

      const authService = new AuthService(
        { getClient: () => prismaMock } as unknown as PrismaService,
        {} as JwtService,
      );

      await expect(
        authService.refreshSession(rawToken, { ipAddress: "127.0.0.1", userAgent: "test" }),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { familyId: "fam-123", revokedAt: null },
        }),
      );
      expect(auditCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "REFRESH_TOKEN_REUSE_DETECTED",
          }),
        }),
      );
    });
  });

  describe("OrganizationsService cross-tenant protections", () => {
    it("blocks switching to an organization where the user has no active membership", async () => {
      const prismaMock = {
        organizationMember: {
          findUnique: vi.fn().mockResolvedValue(null),
        },
      };

      const orgService = new OrganizationsService(
        { getClient: () => prismaMock } as unknown as PrismaService,
        {} as AuthService,
      );

      await expect(
        orgService.switchOrganization(
          {
            userId: "user-1",
            email: "u@brand.in",
            fullName: "User",
            sessionId: "sess-1",
            organizationId: "org-1",
            role: "OWNER",
            memberId: "m-1",
          },
          "org-other-tenant",
          { ipAddress: null, userAgent: null },
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it("prevents updating a member belonging to a different organization", async () => {
      const prismaMock = {
        $transaction: vi.fn(
          async (
            cb: (tx: {
              organizationMember: { findFirst: ReturnType<typeof vi.fn> };
            }) => Promise<unknown>,
          ) =>
            cb({
              organizationMember: {
                findFirst: vi.fn().mockResolvedValue(null),
              },
            }),
        ),
      };

      const orgService = new OrganizationsService(
        { getClient: () => prismaMock } as unknown as PrismaService,
        {} as AuthService,
      );

      await expect(
        orgService.updateMemberRole(
          {
            userId: "user-1",
            email: "u@brand.in",
            fullName: "User",
            sessionId: "sess-1",
            organizationId: "org-a",
            role: "OWNER",
            memberId: "m-a",
          },
          "member-in-org-b",
          "VIEWER",
          { ipAddress: null, userAgent: null },
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it("blocks accepting an invitation issued to another email", async () => {
      const tokenRaw = "invite-token-for-someone-else";
      const prismaMock = {
        invitation: {
          findUnique: vi.fn().mockResolvedValue({
            id: "inv-1",
            organizationId: "org-a",
            email: "intended@brand.in",
            role: "ANALYST",
            status: "PENDING",
            tokenHash: hashTokenSha256(tokenRaw),
            expiresAt: new Date(Date.now() + 60_000),
          }),
        },
      };

      const orgService = new OrganizationsService(
        { getClient: () => prismaMock } as unknown as PrismaService,
        {} as AuthService,
      );

      await expect(
        orgService.acceptInvitation(
          {
            userId: "user-attacker",
            email: "attacker@evil.in",
            fullName: "Attacker",
            sessionId: "sess-1",
            organizationId: "org-x",
            role: "OWNER",
            memberId: "m-x",
          },
          tokenRaw,
          { ipAddress: null, userAgent: null },
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
});
