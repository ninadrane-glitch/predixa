import { Inject, Injectable } from "@nestjs/common";
import {
  buildDataReadiness,
  type DataReadinessResult,
} from "@aii/database/readiness";
import type { AuthenticatedContext } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";

@Injectable()
export class DataReadinessService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async getReadiness(
    authContext: AuthenticatedContext,
  ): Promise<DataReadinessResult> {
    const prisma = this.prismaService.getClient();
    // Always derived from the verified session, never from the request payload.
    const organizationId = authContext.organizationId;

    const org = await prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { minHistoryDaysForForecast: true },
    });

    return buildDataReadiness({
      prisma,
      organizationId,
      minHistoryDaysForForecast: org.minHistoryDaysForForecast,
    });
  }
}
