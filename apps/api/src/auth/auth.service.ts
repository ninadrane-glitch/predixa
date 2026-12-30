import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import {
  type AuthUserProfile,
  DEFAULT_CURRENCY_CODE,
  DEFAULT_TIMEZONE,
  type OrgMembershipSummary,
  PASSWORD_RESET_TTL_MINUTES,
  REFRESH_TOKEN_TTL_SECONDS,
} from "@aii/shared";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from "./auth.dto.js";
import type {
  AccessTokenPayload,
  AuthenticatedContext,
  RequestMeta,
} from "./auth.types.js";
import {
  generateOpaqueToken,
  hashPassword,
  hashTokenSha256,
  slugifyOrganizationName,
  verifyPassword,
} from "./crypto.util.js";

export interface IssuedAuthSession {
  accessToken: string;
  refreshToken: string;
  profile: AuthUserProfile;
}

export function validateTimezoneOrThrow(timezone: string): string {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return timezone;
  } catch {
    throw new BadRequestException(`Invalid IANA timezone: ${timezone}`);
  }
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
    @Inject(JwtService) private readonly jwtService: JwtService,
  ) {}

  async register(
    dto: RegisterDto,
    meta: RequestMeta,
  ): Promise<IssuedAuthSession> {
    const prisma = this.prismaService.getClient();
    const email = dto.email.trim().toLowerCase();
    const currencyCode = (dto.currencyCode ?? DEFAULT_CURRENCY_CODE).toUpperCase();
    const timezone = validateTimezoneOrThrow(dto.timezone ?? DEFAULT_TIMEZONE);

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException("An account with this email already exists.");
    }

    const passwordHash = await hashPassword(dto.password);
    const refreshTokenRaw = generateOpaqueToken(48);
    const refreshTokenHash = hashTokenSha256(refreshTokenRaw);
    const familyId = randomUUID();
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);
    const slugBase = slugifyOrganizationName(dto.organizationName);
    const slug = `${slugBase}-${randomUUID().slice(0, 6)}`;

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          fullName: dto.fullName.trim(),
          lastLoginAt: new Date(),
        },
      });

      const organization = await tx.organization.create({
        data: {
          name: dto.organizationName.trim(),
          slug,
          currencyCode,
          timezone,
          isDemoOrg: false,
        },
      });

      await tx.organizationMember.create({
        data: {
          organizationId: organization.id,
          userId: user.id,
          role: "OWNER",
          isDefault: true,
          isActive: true,
        },
      });

      const session = await tx.refreshTokenSession.create({
        data: {
          userId: user.id,
          activeOrganizationId: organization.id,
          familyId,
          tokenHash: refreshTokenHash,
          expiresAt,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: organization.id,
          actorUserId: user.id,
          action: "USER_REGISTERED",
          entityType: "User",
          entityId: user.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return { user, organization, session };
    });

    const accessToken = await this.signAccessToken({
      sub: created.user.id,
      sid: created.session.id,
      orgId: created.organization.id,
      tv: created.user.tokenVersion,
    });

    const profile = await this.buildUserProfile(
      created.user.id,
      created.organization.id,
    );

    return {
      accessToken,
      refreshToken: refreshTokenRaw,
      profile,
    };
  }

  async login(dto: LoginDto, meta: RequestMeta): Promise<IssuedAuthSession> {
    const prisma = this.prismaService.getClient();
    const email = dto.email.trim().toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        memberships: {
          where: { isActive: true },
          include: { organization: true },
          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException("Invalid email or password.");
    }

    const passwordMatches = await verifyPassword(user.passwordHash, dto.password);
    if (!passwordMatches) {
      throw new UnauthorizedException("Invalid email or password.");
    }

    if (user.memberships.length === 0) {
      throw new ForbiddenException("User has no active organization memberships.");
    }

    const selectedMembership = dto.organizationId
      ? user.memberships.find((m) => m.organizationId === dto.organizationId)
      : user.memberships[0];

    if (!selectedMembership) {
      throw new ForbiddenException(
        "User is not a member of the requested organization.",
      );
    }

    const refreshTokenRaw = generateOpaqueToken(48);
    const refreshTokenHash = hashTokenSha256(refreshTokenRaw);
    const familyId = randomUUID();
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);

    const session = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });

      const createdSession = await tx.refreshTokenSession.create({
        data: {
          userId: user.id,
          activeOrganizationId: selectedMembership.organizationId,
          familyId,
          tokenHash: refreshTokenHash,
          expiresAt,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: selectedMembership.organizationId,
          actorUserId: user.id,
          action: "USER_LOGGED_IN",
          entityType: "RefreshTokenSession",
          entityId: createdSession.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return createdSession;
    });

    const accessToken = await this.signAccessToken({
      sub: user.id,
      sid: session.id,
      orgId: selectedMembership.organizationId,
      tv: user.tokenVersion,
    });

    const profile = await this.buildUserProfile(
      user.id,
      selectedMembership.organizationId,
    );

    return {
      accessToken,
      refreshToken: refreshTokenRaw,
      profile,
    };
  }

  async refreshSession(
    refreshTokenRaw: string | undefined,
    meta: RequestMeta,
  ): Promise<IssuedAuthSession> {
    if (!refreshTokenRaw) {
      throw new UnauthorizedException("Refresh token missing.");
    }

    const prisma = this.prismaService.getClient();
    const tokenHash = hashTokenSha256(refreshTokenRaw);
    const now = new Date();

    const existing = await prisma.refreshTokenSession.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            memberships: {
              where: { isActive: true },
              orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
            },
          },
        },
      },
    });

    if (!existing) {
      throw new UnauthorizedException("Invalid refresh token.");
    }

    // Reuse detection: if a rotated/revoked token is presented again, revoke entire family.
    if (existing.revokedAt !== null) {
      await prisma.$transaction(async (tx) => {
        await tx.refreshTokenSession.updateMany({
          where: { familyId: existing.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.auditLog.create({
          data: {
            organizationId: existing.activeOrganizationId,
            actorUserId: existing.userId,
            action: "REFRESH_TOKEN_REUSE_DETECTED",
            entityType: "RefreshTokenSession",
            entityId: existing.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
        });
      });
      throw new UnauthorizedException(
        "Refresh token reuse detected; session family revoked.",
      );
    }

    if (existing.expiresAt <= now || !existing.user.isActive) {
      await prisma.refreshTokenSession.update({
        where: { id: existing.id },
        data: { revokedAt: now },
      });
      throw new UnauthorizedException("Refresh token expired or user inactive.");
    }

    const activeMembership =
      existing.user.memberships.find(
        (m) => m.organizationId === existing.activeOrganizationId,
      ) ?? existing.user.memberships[0];

    if (!activeMembership) {
      throw new ForbiddenException("No active organization membership found.");
    }

    const nextRefreshRaw = generateOpaqueToken(48);
    const nextRefreshHash = hashTokenSha256(nextRefreshRaw);
    const nextExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);
    const nextSessionId = randomUUID();

    await prisma.$transaction(async (tx) => {
      await tx.refreshTokenSession.update({
        where: { id: existing.id },
        data: {
          revokedAt: now,
          replacedBySessionId: nextSessionId,
        },
      });

      await tx.refreshTokenSession.create({
        data: {
          id: nextSessionId,
          userId: existing.userId,
          activeOrganizationId: activeMembership.organizationId,
          familyId: existing.familyId,
          tokenHash: nextRefreshHash,
          expiresAt: nextExpiresAt,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    const accessToken = await this.signAccessToken({
      sub: existing.user.id,
      sid: nextSessionId,
      orgId: activeMembership.organizationId,
      tv: existing.user.tokenVersion,
    });

    const profile = await this.buildUserProfile(
      existing.user.id,
      activeMembership.organizationId,
    );

    return {
      accessToken,
      refreshToken: nextRefreshRaw,
      profile,
    };
  }

  async logout(
    refreshTokenRaw: string | undefined,
    accessTokenRaw: string | undefined,
    meta: RequestMeta,
  ): Promise<void> {
    const prisma = this.prismaService.getClient();
    const now = new Date();

    if (refreshTokenRaw) {
      const tokenHash = hashTokenSha256(refreshTokenRaw);
      const session = await prisma.refreshTokenSession.findUnique({
        where: { tokenHash },
      });
      if (session) {
        await prisma.$transaction(async (tx) => {
          await tx.refreshTokenSession.updateMany({
            where: { familyId: session.familyId, revokedAt: null },
            data: { revokedAt: now },
          });
          await tx.auditLog.create({
            data: {
              organizationId: session.activeOrganizationId,
              actorUserId: session.userId,
              action: "USER_LOGGED_OUT",
              entityType: "RefreshTokenSession",
              entityId: session.id,
              ipAddress: meta.ipAddress,
              userAgent: meta.userAgent,
            },
          });
        });
        return;
      }
    }

    if (accessTokenRaw) {
      try {
        const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(
          accessTokenRaw,
        );
        const session = await prisma.refreshTokenSession.findUnique({
          where: { id: payload.sid },
        });
        if (session) {
          await prisma.refreshTokenSession.updateMany({
            where: { familyId: session.familyId, revokedAt: null },
            data: { revokedAt: now },
          });
        }
      } catch {
        // Already expired or invalid; clearing cookies still completes logout cleanly.
      }
    }
  }

  async forgotPassword(
    dto: ForgotPasswordDto,
    meta: RequestMeta,
  ): Promise<{ message: string; devPreviewToken?: string }> {
    const prisma = this.prismaService.getClient();
    const email = dto.email.trim().toLowerCase();
    const genericMessage =
      "If an active account exists for that email, password reset instructions have been generated.";

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.isActive) {
      return { message: genericMessage };
    }

    const resetTokenRaw = generateOpaqueToken(36);
    const resetTokenHash = hashTokenSha256(resetTokenRaw);
    const expiresAt = new Date(
      Date.now() + PASSWORD_RESET_TTL_MINUTES * 60 * 1000,
    );

    await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });

      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: resetTokenHash,
          expiresAt,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          action: "PASSWORD_RESET_REQUESTED",
          entityType: "User",
          entityId: user.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    if (process.env.NODE_ENV !== "production") {
      return { message: genericMessage, devPreviewToken: resetTokenRaw };
    }

    return { message: genericMessage };
  }

  async resetPassword(
    dto: ResetPasswordDto,
    meta: RequestMeta,
  ): Promise<{ message: string }> {
    const prisma = this.prismaService.getClient();
    const tokenHash = hashTokenSha256(dto.token);
    const now = new Date();

    const record = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!record || record.usedAt !== null || record.expiresAt <= now) {
      throw new BadRequestException("Invalid or expired password reset token.");
    }

    if (!record.user.isActive) {
      throw new ForbiddenException("Account is inactive.");
    }

    const newPasswordHash = await hashPassword(dto.newPassword);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: record.userId },
        data: {
          passwordHash: newPasswordHash,
          tokenVersion: { increment: 1 },
        },
      });

      await tx.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: now },
      });

      await tx.refreshTokenSession.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: now },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: record.userId,
          action: "PASSWORD_RESET_COMPLETED",
          entityType: "User",
          entityId: record.userId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return { message: "Password has been reset. Please log in again." };
  }

  async getMe(authContext: AuthenticatedContext): Promise<AuthUserProfile> {
    return this.buildUserProfile(authContext.userId, authContext.organizationId);
  }

  async updateProfile(
    authContext: AuthenticatedContext,
    fullName: string,
    meta: RequestMeta,
  ): Promise<AuthUserProfile> {
    const prisma = this.prismaService.getClient();
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: authContext.userId },
        data: { fullName: fullName.trim() },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "USER_PROFILE_UPDATED",
          entityType: "User",
          entityId: authContext.userId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });
    return this.buildUserProfile(authContext.userId, authContext.organizationId);
  }

  async rotateSessionForOrganization(
    authContext: AuthenticatedContext,
    targetOrganizationId: string,
    meta: RequestMeta,
  ): Promise<IssuedAuthSession> {
    const prisma = this.prismaService.getClient();
    const now = new Date();

    const currentSession = await prisma.refreshTokenSession.findUnique({
      where: { id: authContext.sessionId },
      include: { user: true },
    });

    if (!currentSession || currentSession.revokedAt !== null) {
      throw new UnauthorizedException("Current session is no longer active.");
    }

    const nextRefreshRaw = generateOpaqueToken(48);
    const nextRefreshHash = hashTokenSha256(nextRefreshRaw);
    const nextExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);
    const nextSessionId = randomUUID();

    await prisma.$transaction(async (tx) => {
      await tx.refreshTokenSession.update({
        where: { id: currentSession.id },
        data: {
          revokedAt: now,
          replacedBySessionId: nextSessionId,
        },
      });

      await tx.refreshTokenSession.create({
        data: {
          id: nextSessionId,
          userId: authContext.userId,
          activeOrganizationId: targetOrganizationId,
          familyId: currentSession.familyId,
          tokenHash: nextRefreshHash,
          expiresAt: nextExpiresAt,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    const accessToken = await this.signAccessToken({
      sub: authContext.userId,
      sid: nextSessionId,
      orgId: targetOrganizationId,
      tv: currentSession.user.tokenVersion,
    });

    const profile = await this.buildUserProfile(
      authContext.userId,
      targetOrganizationId,
    );

    return {
      accessToken,
      refreshToken: nextRefreshRaw,
      profile,
    };
  }

  async signAccessToken(payload: AccessTokenPayload): Promise<string> {
    return this.jwtService.signAsync(payload);
  }

  async buildUserProfile(
    userId: string,
    activeOrganizationId: string,
  ): Promise<AuthUserProfile> {
    const prisma = this.prismaService.getClient();
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        memberships: {
          where: { isActive: true },
          include: { organization: true },
          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        },
      },
    });

    const memberships: OrgMembershipSummary[] = user.memberships.map((m) => ({
      organizationId: m.organizationId,
      organizationName: m.organization.name,
      organizationSlug: m.organization.slug,
      currencyCode: m.organization.currencyCode,
      timezone: m.organization.timezone,
      role: m.role,
      isDefault: m.isDefault,
      isDemoOrg: m.organization.isDemoOrg,
      onboardingStep: m.organization.onboardingStep,
      onboardingCompletedAt: m.organization.onboardingCompletedAt
        ? m.organization.onboardingCompletedAt.toISOString()
        : null,
    }));

    const activeOrganization =
      memberships.find((m) => m.organizationId === activeOrganizationId) ?? null;

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      activeOrganization,
      memberships,
    };
  }
}
