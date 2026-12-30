import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import {
  buildMainDecisionDashboard,
  listSalesChannels,
} from "@aii/database/dashboard";
import type { DashboardOverviewResponse } from "@aii/shared";
import type { AuthenticatedContext } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { DashboardOverviewQueryDto } from "./dashboard.dto.js";

@Injectable()
export class DashboardService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async getOverview(
    authContext: AuthenticatedContext,
    query: DashboardOverviewQueryDto,
  ): Promise<DashboardOverviewResponse> {
    if (query.startDate && query.endDate) {
      if (query.startDate.slice(0, 10) > query.endDate.slice(0, 10)) {
        throw new BadRequestException(
          "startDate must be earlier than or equal to endDate.",
        );
      }
    }

    const prisma = this.prismaService.getClient();
    return buildMainDecisionDashboard({
      prisma,
      organizationId: authContext.organizationId,
      filters: {
        startDate: query.startDate,
        endDate: query.endDate,
        warehouseId: query.warehouseId,
        categoryId: query.categoryId,
        skuId: query.skuId,
        channel: query.channel,
        recommendationStatus: query.recommendationStatus,
        page: query.page,
        pageSize: query.pageSize,
      },
    });
  }

  async listChannels(
    authContext: AuthenticatedContext,
  ): Promise<{ channels: string[] }> {
    const prisma = this.prismaService.getClient();
    const channels = await listSalesChannels({
      prisma,
      organizationId: authContext.organizationId,
    });
    return { channels };
  }
}
