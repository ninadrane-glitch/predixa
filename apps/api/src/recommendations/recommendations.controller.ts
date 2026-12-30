import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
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
  AssignCentralRecDto,
  CommentCentralRecDto,
  EditCentralRecDto,
  LifecycleTransitionDto,
  RecommendationListQueryDto,
  RejectCentralRecDto,
  RunRecommendationsDto,
} from "./recommendations.dto.js";
import { RecommendationsService } from "./recommendations.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("recommendations")
export class RecommendationsController {
  constructor(
    @Inject(RecommendationsService)
    private readonly recommendationsService: RecommendationsService,
  ) {}

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("run")
  runEngine(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: RunRecommendationsDto,
  ) {
    return this.recommendationsService.runEngine(authContext, dto);
  }

  @Get()
  list(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: RecommendationListQueryDto,
  ) {
    return this.recommendationsService.list(authContext, query);
  }

  @Get(":id")
  getOne(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.recommendationsService.getOne(authContext, id);
  }

  @Roles("OWNER", "ADMIN", "MANAGER", "ANALYST")
  @Post(":id/review")
  review(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: LifecycleTransitionDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.recommendationsService.review(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Patch(":id/edit")
  edit(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: EditCentralRecDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.recommendationsService.edit(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post(":id/approve")
  approve(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: LifecycleTransitionDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.recommendationsService.approve(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post(":id/reject")
  reject(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: RejectCentralRecDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.recommendationsService.reject(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post(":id/start")
  startProgress(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: LifecycleTransitionDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.recommendationsService.startProgress(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post(":id/complete")
  complete(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: LifecycleTransitionDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.recommendationsService.complete(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post(":id/expire")
  expire(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: LifecycleTransitionDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.recommendationsService.expire(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post(":id/assign")
  assign(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: AssignCentralRecDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.recommendationsService.assign(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER", "ANALYST")
  @Post(":id/comment")
  addComment(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: CommentCentralRecDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.recommendationsService.addComment(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }
}
