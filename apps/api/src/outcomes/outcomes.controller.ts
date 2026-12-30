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
  OutcomesQueryDto,
  SyncOutcomesDto,
  UpdateOutcomeNotesDto,
} from "./outcomes.dto.js";
import { OutcomesService } from "./outcomes.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("outcomes")
export class OutcomesController {
  constructor(
    @Inject(OutcomesService) private readonly outcomesService: OutcomesService,
  ) {}

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("sync")
  sync(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: SyncOutcomesDto,
  ) {
    return this.outcomesService.sync(authContext, dto);
  }

  @Get("summary")
  summary(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.outcomesService.summary(authContext);
  }

  @Get()
  list(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: OutcomesQueryDto,
  ) {
    return this.outcomesService.list(authContext, query);
  }

  @Get(":recommendationId")
  getOne(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("recommendationId", new ParseUUIDPipe()) recommendationId: string,
  ) {
    return this.outcomesService.getOne(authContext, recommendationId);
  }

  @Roles("OWNER", "ADMIN", "MANAGER", "ANALYST")
  @Post(":recommendationId/notes")
  saveNotes(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("recommendationId", new ParseUUIDPipe()) recommendationId: string,
    @Body() dto: UpdateOutcomeNotesDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.outcomesService.saveNotes(
      authContext,
      recommendationId,
      dto,
      extractMeta(req),
    );
  }
}
