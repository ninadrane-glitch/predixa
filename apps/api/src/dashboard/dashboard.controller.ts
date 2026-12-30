import { Controller, Get, Inject, Query } from "@nestjs/common";
import { CurrentAuth } from "../auth/auth.decorators.js";
import type { AuthenticatedContext } from "../auth/auth.types.js";
import { DashboardOverviewQueryDto } from "./dashboard.dto.js";
import { DashboardService } from "./dashboard.service.js";

@Controller("dashboard")
export class DashboardController {
  constructor(
    @Inject(DashboardService)
    private readonly dashboardService: DashboardService,
  ) {}

  @Get()
  getOverview(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: DashboardOverviewQueryDto,
  ) {
    return this.dashboardService.getOverview(authContext, query);
  }

  @Get("channels")
  listChannels(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.dashboardService.listChannels(authContext);
  }
}
