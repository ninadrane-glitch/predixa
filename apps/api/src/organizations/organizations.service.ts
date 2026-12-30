import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  DEFAULT_CURRENCY_CODE,
  DEFAULT_TIMEZONE,
  INVITATION_TTL_HOURS,
  type ForecastMethodCode,
  type InvitationSummary,
  type OrganizationMemberSummary,
  type OrganizationSettingsDetail,
  type OrgRole,
  type SafetyStockMethod,
  type SalesChannel,
  type WeightedForecastWeights,
} from "@aii/shared";
import {
  AuthService,
  type IssuedAuthSession,
  validateTimezoneOrThrow,
} from "../auth/auth.service.js";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import {
  generateOpaqueToken,
  hashTokenSha256,
  slugifyOrganizationName,
} from "../auth/crypto.util.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  CreateInvitationDto,
  CreateOrganizationDto,
  UpdateOrganizationSettingsDto,
} from "./organizations.dto.js";

@Injectable()
export class OrganizationsService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
    @Inject(AuthService) private readonly authService: AuthService,
  ) {}

  async createOrganization(
    authContext: AuthenticatedContext,
    dto: CreateOrganizationDto,
    meta: RequestMeta,
  ): Promise<IssuedAuthSession> {
    const prisma = this.prismaService.getClient();
    const currencyCode = (dto.currencyCode ?? DEFAULT_CURRENCY_CODE).toUpperCase();
    const timezone = validateTimezoneOrThrow(dto.timezone ?? DEFAULT_TIMEZONE);
    const slug = `${slugifyOrganizationName(dto.name)}-${randomUUID().slice(0, 6)}`;

    const organization = await prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: dto.name.trim(),
          slug,
          currencyCode,
          timezone,
          isDemoOrg: false,
        },
      });

      await tx.organizationMember.create({
        data: {
          organizationId: org.id,
          userId: authContext.userId,
          role: "OWNER",
          isDefault: false,
          isActive: true,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: org.id,
          actorUserId: authContext.userId,
          action: "ORGANIZATION_CREATED",
          entityType: "Organization",
          entityId: org.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return org;
    });

    return this.authService.rotateSessionForOrganization(
      authContext,
      organization.id,
      meta,
    );
  }

  async switchOrganization(
    authContext: AuthenticatedContext,
    targetOrganizationId: string,
    meta: RequestMeta,
  ): Promise<IssuedAuthSession> {
    const prisma = this.prismaService.getClient();

    const membership = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: targetOrganizationId,
          userId: authContext.userId,
        },
      },
    });

    if (!membership || !membership.isActive) {
      throw new ForbiddenException(
        "You do not have an active membership in the requested organization.",
      );
    }

    await prisma.auditLog.create({
      data: {
        organizationId: targetOrganizationId,
        actorUserId: authContext.userId,
        action: "ORGANIZATION_SWITCHED",
        entityType: "Organization",
        entityId: targetOrganizationId,
        metadataJson: { previousOrganizationId: authContext.organizationId },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    return this.authService.rotateSessionForOrganization(
      authContext,
      targetOrganizationId,
      meta,
    );
  }

  async getActiveOrganization(
    authContext: AuthenticatedContext,
  ): Promise<OrganizationSettingsDetail> {
    const prisma = this.prismaService.getClient();
    const org = await prisma.organization.findUnique({
      where: { id: authContext.organizationId },
    });
    if (!org) {
      throw new NotFoundException("Active organization not found.");
    }
    return this.toOrganizationDetail(org);
  }

  async updateSettings(
    authContext: AuthenticatedContext,
    dto: UpdateOrganizationSettingsDto,
    meta: RequestMeta,
  ): Promise<OrganizationSettingsDetail> {
    const prisma = this.prismaService.getClient();
    const timezone =
      dto.timezone !== undefined
        ? validateTimezoneOrThrow(dto.timezone)
        : undefined;

    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.organization.update({
        where: { id: authContext.organizationId },
        data: {
          name: dto.name?.trim(),
          industry: dto.industry?.trim(),
          currencyCode: dto.currencyCode?.toUpperCase(),
          timezone,
          salesChannelsJson: dto.salesChannels,
          minHistoryDaysForForecast: dto.minHistoryDaysForForecast,
          defaultSafetyStockDays: dto.defaultSafetyStockDays,
          defaultReviewPeriodDays: dto.defaultReviewPeriodDays,
          targetStockCoverageDays: dto.targetStockCoverageDays,
          safetyStockMethod: dto.safetyStockMethod,
          excessCoverDaysThreshold: dto.excessCoverDaysThreshold,
          slowMovingWindowDays: dto.slowMovingWindowDays,
          defaultForecastMethod: dto.defaultForecastMethod,
          stockoutHorizonDays: dto.stockoutHorizonDays,
          stockoutHighRiskBufferPct: dto.stockoutHighRiskBufferPct,
          ...(dto.weightedForecastConfig !== undefined
            ? { weightedForecastConfigJson: dto.weightedForecastConfig as object }
            : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "ORGANIZATION_SETTINGS_UPDATED",
          entityType: "Organization",
          entityId: authContext.organizationId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return record;
    });

    return this.toOrganizationDetail(updated);
  }

  private toOrganizationDetail(org: {
    id: string;
    name: string;
    slug: string;
    industry: string | null;
    currencyCode: string;
    timezone: string;
    salesChannelsJson: unknown;
    minHistoryDaysForForecast: number;
    defaultSafetyStockDays: number;
    defaultReviewPeriodDays: number;
    targetStockCoverageDays: number;
    safetyStockMethod: string;
    excessCoverDaysThreshold: number;
    slowMovingWindowDays: number;
    defaultForecastMethod?: string;
    stockoutHorizonDays?: number;
    stockoutHighRiskBufferPct?: number;
    weightedForecastConfigJson?: unknown;
    onboardingCompletedAt: Date | null;
  }): OrganizationSettingsDetail {
    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      industry: org.industry,
      currencyCode: org.currencyCode,
      timezone: org.timezone,
      salesChannels: Array.isArray(org.salesChannelsJson)
        ? (org.salesChannelsJson as SalesChannel[])
        : [],
      minHistoryDaysForForecast: org.minHistoryDaysForForecast,
      defaultSafetyStockDays: org.defaultSafetyStockDays,
      defaultReviewPeriodDays: org.defaultReviewPeriodDays,
      targetStockCoverageDays: org.targetStockCoverageDays,
      safetyStockMethod: org.safetyStockMethod as SafetyStockMethod,
      excessCoverDaysThreshold: org.excessCoverDaysThreshold,
      slowMovingWindowDays: org.slowMovingWindowDays,
      defaultForecastMethod:
        (org.defaultForecastMethod as ForecastMethodCode | undefined) ?? "MA_30",
      stockoutHorizonDays: org.stockoutHorizonDays ?? 30,
      stockoutHighRiskBufferPct: org.stockoutHighRiskBufferPct ?? 15,
      weightedForecastConfig:
        (org.weightedForecastConfigJson as WeightedForecastWeights | null | undefined) ??
        null,
      onboardingCompletedAt: org.onboardingCompletedAt
        ? org.onboardingCompletedAt.toISOString()
        : null,
    };
  }

  async listMembers(
    authContext: AuthenticatedContext,
  ): Promise<OrganizationMemberSummary[]> {
    const prisma = this.prismaService.getClient();
    const rows = await prisma.organizationMember.findMany({
      where: {
        organizationId: authContext.organizationId,
        isActive: true,
      },
      include: {
        user: {
          select: { id: true, email: true, fullName: true },
        },
      },
      orderBy: [{ createdAt: "asc" }],
    });

    return rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      email: row.user.email,
      fullName: row.user.fullName,
      role: row.role,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async updateMemberRole(
    authContext: AuthenticatedContext,
    memberId: string,
    newRole: OrgRole,
    meta: RequestMeta,
  ): Promise<OrganizationMemberSummary> {
    const prisma = this.prismaService.getClient();

    return prisma.$transaction(async (tx) => {
      const target = await tx.organizationMember.findFirst({
        where: {
          id: memberId,
          organizationId: authContext.organizationId,
          isActive: true,
        },
        include: {
          user: { select: { id: true, email: true, fullName: true } },
        },
      });

      if (!target) {
        throw new NotFoundException(
          "Member not found in active organization.",
        );
      }

      if (
        (target.role === "OWNER" || newRole === "OWNER") &&
        authContext.role !== "OWNER"
      ) {
        throw new ForbiddenException(
          "Only an organization OWNER can assign or modify OWNER roles.",
        );
      }

      if (target.role === "OWNER" && newRole !== "OWNER") {
        const ownerCount = await tx.organizationMember.count({
          where: {
            organizationId: authContext.organizationId,
            role: "OWNER",
            isActive: true,
          },
        });
        if (ownerCount <= 1) {
          throw new BadRequestException(
            "Organization must retain at least one active OWNER.",
          );
        }
      }

      const updated = await tx.organizationMember.update({
        where: {
          organizationId_id: {
            organizationId: authContext.organizationId,
            id: target.id,
          },
        },
        data: { role: newRole },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "MEMBER_ROLE_UPDATED",
          entityType: "OrganizationMember",
          entityId: updated.id,
          metadataJson: { previousRole: target.role, newRole },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return {
        id: updated.id,
        userId: updated.userId,
        email: target.user.email,
        fullName: target.user.fullName,
        role: updated.role,
        isActive: updated.isActive,
        createdAt: updated.createdAt.toISOString(),
      };
    });
  }

  async createInvitation(
    authContext: AuthenticatedContext,
    dto: CreateInvitationDto,
    meta: RequestMeta,
  ): Promise<InvitationSummary> {
    const prisma = this.prismaService.getClient();
    const email = dto.email.trim().toLowerCase();

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      const existingMember = await prisma.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId: authContext.organizationId,
            userId: existingUser.id,
          },
        },
      });
      if (existingMember && existingMember.isActive) {
        throw new ConflictException(
          "User is already an active member of this organization.",
        );
      }
    }

    const tokenRaw = generateOpaqueToken(36);
    const tokenHash = hashTokenSha256(tokenRaw);
    const expiresAt = new Date(
      Date.now() + INVITATION_TTL_HOURS * 60 * 60 * 1000,
    );

    const invitation = await prisma.$transaction(async (tx) => {
      await tx.invitation.updateMany({
        where: {
          organizationId: authContext.organizationId,
          email,
          status: "PENDING",
        },
        data: { status: "REVOKED" },
      });

      const created = await tx.invitation.create({
        data: {
          organizationId: authContext.organizationId,
          email,
          role: dto.role,
          tokenHash,
          status: "PENDING",
          invitedByMemberId: authContext.memberId,
          expiresAt,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "INVITATION_CREATED",
          entityType: "Invitation",
          entityId: created.id,
          metadataJson: { email, role: dto.role },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return created;
    });

    const summary: InvitationSummary = {
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt.toISOString(),
      createdAt: invitation.createdAt.toISOString(),
    };

    if (process.env.NODE_ENV !== "production") {
      summary.devPreviewToken = tokenRaw;
    }

    return summary;
  }

  async listInvitations(
    authContext: AuthenticatedContext,
  ): Promise<InvitationSummary[]> {
    const prisma = this.prismaService.getClient();
    const rows = await prisma.invitation.findMany({
      where: { organizationId: authContext.organizationId },
      orderBy: [{ createdAt: "desc" }],
      take: 50,
    });

    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      role: row.role,
      status: row.status,
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async acceptInvitation(
    authContext: AuthenticatedContext,
    tokenRaw: string,
    meta: RequestMeta,
  ): Promise<IssuedAuthSession> {
    const prisma = this.prismaService.getClient();
    const tokenHash = hashTokenSha256(tokenRaw);
    const now = new Date();

    const invitation = await prisma.invitation.findUnique({
      where: { tokenHash },
    });

    if (!invitation || invitation.status !== "PENDING") {
      throw new BadRequestException("Invalid or already used invitation.");
    }

    if (invitation.expiresAt <= now) {
      await prisma.invitation.update({
        where: { id: invitation.id },
        data: { status: "EXPIRED" },
      });
      throw new BadRequestException("Invitation has expired.");
    }

    if (invitation.email.toLowerCase() !== authContext.email.toLowerCase()) {
      throw new ForbiddenException(
        "This invitation was issued to a different email address.",
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.organizationMember.upsert({
        where: {
          organizationId_userId: {
            organizationId: invitation.organizationId,
            userId: authContext.userId,
          },
        },
        update: {
          role: invitation.role,
          isActive: true,
        },
        create: {
          organizationId: invitation.organizationId,
          userId: authContext.userId,
          role: invitation.role,
          isDefault: false,
          isActive: true,
        },
      });

      await tx.invitation.update({
        where: { id: invitation.id },
        data: {
          status: "ACCEPTED",
          acceptedByUserId: authContext.userId,
          acceptedAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: invitation.organizationId,
          actorUserId: authContext.userId,
          action: "INVITATION_ACCEPTED",
          entityType: "Invitation",
          entityId: invitation.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.authService.rotateSessionForOrganization(
      authContext,
      invitation.organizationId,
      meta,
    );
  }

  async listAuditLogs(authContext: AuthenticatedContext) {
    const prisma = this.prismaService.getClient();
    return prisma.auditLog.findMany({
      where: { organizationId: authContext.organizationId },
      orderBy: [{ createdAt: "desc" }],
      take: 50,
    });
  }
}
