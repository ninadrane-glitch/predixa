import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { CurrentAuth, Roles } from "../auth/auth.decorators.js";
import type {
  AuthenticatedContext,
  RequestMeta,
  RequestWithAuth,
} from "../auth/auth.types.js";
import {
  ExcessDashboardQueryDto,
  ExcessItemsQueryDto,
  RecordExcessDecisionDto,
  RunExcessAnalysisDto,
} from "./excess-inventory.dto.js";
import { ExcessInventoryService } from "./excess-inventory.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("excess-inventory")
export class ExcessInventoryController {
  constructor(
    @Inject(ExcessInventoryService)
    private readonly excessInventoryService: ExcessInventoryService,
  ) {}

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("run")
  runAnalysis(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: RunExcessAnalysisDto,
  ) {
    return this.excessInventoryService.runAnalysis(authContext, dto);
  }

  @Get("dashboard")
  getDashboard(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: ExcessDashboardQueryDto,
  ) {
    return this.excessInventoryService.getDashboard(authContext, query);
  }

  @Get("items")
  listItems(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: ExcessItemsQueryDto,
  ) {
    return this.excessInventoryService.listItems(authContext, query);
  }

  @Roles("OWNER", "ADMIN", "MANAGER", "ANALYST")
  @Post("items/:id/action")
  recordDecision(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: RecordExcessDecisionDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.excessInventoryService.recordDecision(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }
}
