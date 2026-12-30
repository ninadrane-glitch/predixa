import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  OnboardingStatePayload,
  OnboardingSupplierDraft,
  OnboardingWarehouseDraft,
  SafetyStockMethod,
  SalesChannel,
} from "@aii/shared";
import { validateTimezoneOrThrow } from "../auth/auth.service.js";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { SaveOnboardingProgressDto } from "./onboarding.dto.js";

interface StoredOnboardingDraft {
  warehouses?: OnboardingWarehouseDraft[];
  suppliers?: OnboardingSupplierDraft[];
}

@Injectable()
export class OnboardingService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async getState(
    authContext: AuthenticatedContext,
  ): Promise<OnboardingStatePayload> {
    const prisma = this.prismaService.getClient();
    const org = await prisma.organization.findUnique({
      where: { id: authContext.organizationId },
      include: {
        warehouses: {
          where: { isActive: true },
          orderBy: { createdAt: "asc" },
          take: 20,
        },
        suppliers: {
          where: { isActive: true },
          include: {
            supplierSkus: {
              include: { sku: { select: { skuCode: true } } },
              take: 1,
            },
          },
          orderBy: { createdAt: "asc" },
          take: 20,
        },
      },
    });

    if (!org) {
      throw new NotFoundException("Active organization not found.");
    }

    const draft = (org.onboardingStateJson ?? {}) as StoredOnboardingDraft;
    const warehouses: OnboardingWarehouseDraft[] =
      draft.warehouses ??
      org.warehouses.map((w) => ({
        name: w.name,
        code: w.code,
        city: w.city ?? undefined,
        state: w.state ?? undefined,
        address: w.address ?? undefined,
      }));

    const suppliers: OnboardingSupplierDraft[] =
      draft.suppliers ??
      org.suppliers.map((s) => ({
        name: s.name,
        code: s.code,
        skuCode: s.supplierSkus[0]?.sku.skuCode ?? undefined,
        defaultLeadTimeDays: s.defaultLeadTimeDays,
      }));

    return {
      organizationId: org.id,
      onboardingStep: org.onboardingStep,
      onboardingCompletedAt: org.onboardingCompletedAt
        ? org.onboardingCompletedAt.toISOString()
        : null,
      businessProfile: {
        businessName: org.name,
        industry: org.industry ?? "",
        currencyCode: org.currencyCode,
        timezone: org.timezone,
      },
      salesChannels: Array.isArray(org.salesChannelsJson)
        ? (org.salesChannelsJson as SalesChannel[])
        : [],
      warehouses,
      suppliers,
      planningPreferences: {
        defaultReviewPeriodDays: org.defaultReviewPeriodDays,
        targetStockCoverageDays: org.targetStockCoverageDays,
        defaultSafetyStockDays: org.defaultSafetyStockDays,
        safetyStockMethod: org.safetyStockMethod as SafetyStockMethod,
      },
    };
  }

  async saveProgress(
    authContext: AuthenticatedContext,
    dto: SaveOnboardingProgressDto,
    meta: RequestMeta,
  ): Promise<OnboardingStatePayload> {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.organization.findUnique({
      where: { id: authContext.organizationId },
    });
    if (!existing) {
      throw new NotFoundException("Active organization not found.");
    }

    const timezone = dto.businessProfile
      ? validateTimezoneOrThrow(dto.businessProfile.timezone)
      : undefined;

    const currentDraft = (existing.onboardingStateJson ??
      {}) as StoredOnboardingDraft;
    const nextDraft: StoredOnboardingDraft = {
      warehouses: dto.warehouses ?? currentDraft.warehouses,
      suppliers: dto.suppliers ?? currentDraft.suppliers,
    };

    await prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: authContext.organizationId },
        data: {
          onboardingStep: dto.onboardingStep,
          name: dto.businessProfile?.businessName.trim(),
          industry: dto.businessProfile?.industry.trim(),
          currencyCode: dto.businessProfile?.currencyCode.toUpperCase(),
          timezone,
          salesChannelsJson: dto.salesChannels,
          defaultReviewPeriodDays:
            dto.planningPreferences?.defaultReviewPeriodDays,
          targetStockCoverageDays:
            dto.planningPreferences?.targetStockCoverageDays,
          defaultSafetyStockDays:
            dto.planningPreferences?.defaultSafetyStockDays,
          safetyStockMethod: dto.planningPreferences?.safetyStockMethod,
          onboardingStateJson: nextDraft as object,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "ONBOARDING_PROGRESS_SAVED",
          entityType: "Organization",
          entityId: authContext.organizationId,
          metadataJson: { onboardingStep: dto.onboardingStep },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.getState(authContext);
  }

  async completeOnboarding(
    authContext: AuthenticatedContext,
    dto: SaveOnboardingProgressDto,
    meta: RequestMeta,
  ): Promise<OnboardingStatePayload> {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.organization.findUnique({
      where: { id: authContext.organizationId },
    });
    if (!existing) {
      throw new NotFoundException("Active organization not found.");
    }

    const businessName =
      dto.businessProfile?.businessName.trim() ?? existing.name;
    const industry = dto.businessProfile?.industry.trim() ?? existing.industry;
    if (!businessName || !industry) {
      throw new BadRequestException(
        "Business name and industry must be completed before finishing onboarding.",
      );
    }

    const timezone = validateTimezoneOrThrow(
      dto.businessProfile?.timezone ?? existing.timezone,
    );
    const currencyCode = (
      dto.businessProfile?.currencyCode ?? existing.currencyCode
    ).toUpperCase();

    const currentDraft = (existing.onboardingStateJson ??
      {}) as StoredOnboardingDraft;
    const warehouses = dto.warehouses ?? currentDraft.warehouses ?? [];
    const suppliers = dto.suppliers ?? currentDraft.suppliers ?? [];
    const salesChannels =
      dto.salesChannels ??
      (Array.isArray(existing.salesChannelsJson)
        ? (existing.salesChannelsJson as SalesChannel[])
        : []);

    await prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: authContext.organizationId },
        data: {
          name: businessName,
          industry,
          currencyCode,
          timezone,
          salesChannelsJson: salesChannels,
          defaultReviewPeriodDays:
            dto.planningPreferences?.defaultReviewPeriodDays ??
            existing.defaultReviewPeriodDays,
          targetStockCoverageDays:
            dto.planningPreferences?.targetStockCoverageDays ??
            existing.targetStockCoverageDays,
          defaultSafetyStockDays:
            dto.planningPreferences?.defaultSafetyStockDays ??
            existing.defaultSafetyStockDays,
          safetyStockMethod:
            dto.planningPreferences?.safetyStockMethod ??
            existing.safetyStockMethod,
          onboardingStep: 6,
          onboardingCompletedAt: new Date(),
          onboardingStateJson: { warehouses, suppliers } as object,
        },
      });

      for (const wh of warehouses) {
        const normalizedCode = wh.code.trim().toUpperCase();
        await tx.warehouse.upsert({
          where: {
            organizationId_code: {
              organizationId: authContext.organizationId,
              code: normalizedCode,
            },
          },
          update: {
            name: wh.name.trim(),
            city: wh.city?.trim() || null,
            state: wh.state?.trim() || null,
            address: wh.address?.trim() || null,
            isActive: true,
          },
          create: {
            organizationId: authContext.organizationId,
            code: normalizedCode,
            name: wh.name.trim(),
            city: wh.city?.trim() || null,
            state: wh.state?.trim() || null,
            address: wh.address?.trim() || null,
            isActive: true,
          },
        });
      }

      for (const sup of suppliers) {
        const normalizedSupCode = sup.code.trim().toUpperCase();
        const supplierRecord = await tx.supplier.upsert({
          where: {
            organizationId_code: {
              organizationId: authContext.organizationId,
              code: normalizedSupCode,
            },
          },
          update: {
            name: sup.name.trim(),
            defaultLeadTimeDays: sup.defaultLeadTimeDays ?? null,
            currencyCode,
            isActive: true,
          },
          create: {
            organizationId: authContext.organizationId,
            code: normalizedSupCode,
            name: sup.name.trim(),
            defaultLeadTimeDays: sup.defaultLeadTimeDays ?? null,
            currencyCode,
            isActive: true,
          },
        });

        const rawSkuCode = sup.skuCode?.trim().toUpperCase();
        if (rawSkuCode) {
          const skuRecord = await tx.sKU.upsert({
            where: {
              organizationId_skuCode: {
                organizationId: authContext.organizationId,
                skuCode: rawSkuCode,
              },
            },
            update: {},
            create: {
              organizationId: authContext.organizationId,
              skuCode: rawSkuCode,
              name: rawSkuCode,
              currencyCode,
              isActive: true,
            },
          });

          await tx.supplierSKU.upsert({
            where: {
              organizationId_supplierId_skuId: {
                organizationId: authContext.organizationId,
                supplierId: supplierRecord.id,
                skuId: skuRecord.id,
              },
            },
            update: {
              leadTimeDays: sup.defaultLeadTimeDays ?? null,
              isPrimary: true,
              isActive: true,
            },
            create: {
              organizationId: authContext.organizationId,
              supplierId: supplierRecord.id,
              skuId: skuRecord.id,
              leadTimeDays: sup.defaultLeadTimeDays ?? null,
              currencyCode,
              isPrimary: true,
              isActive: true,
            },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "ONBOARDING_COMPLETED",
          entityType: "Organization",
          entityId: authContext.organizationId,
          metadataJson: {
            warehouseCount: warehouses.length,
            supplierCount: suppliers.length,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.getState(authContext);
  }
}
