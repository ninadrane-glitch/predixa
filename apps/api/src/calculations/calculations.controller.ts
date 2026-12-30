import {
  Body,
  Controller,
  Get,
  Inject,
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
import { ListQueryDto } from "../common/pagination.dto.js";
import {
  CalculationResultQueryDto,
  RunCalculationsDto,
} from "./calculations.dto.js";
import { CalculationsService } from "./calculations.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("calculations")
export class CalculationsController {
  constructor(
    @Inject(CalculationsService)
    private readonly calculationsService: CalculationsService,
  ) {}

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("run")
  runCalculations(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: RunCalculationsDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.calculationsService.runCalculations(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Get("runs")
  listRuns(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: ListQueryDto,
  ) {
    return this.calculationsService.listRuns(
      authContext,
      query.page ?? 1,
      query.pageSize ?? 20,
    );
  }

  @Get("results")
  listResults(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: CalculationResultQueryDto,
  ) {
    return this.calculationsService.listResults(authContext, query);
  }
}
