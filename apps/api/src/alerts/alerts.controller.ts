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
  AlertNoteDto,
  AlertsQueryDto,
  AssignAlertDto,
  DismissAlertDto,
  SyncAlertsDto,
} from "./alerts.dto.js";
import { AlertsService } from "./alerts.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("alerts")
export class AlertsController {
  constructor(
    @Inject(AlertsService) private readonly alertsService: AlertsService,
  ) {}

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("sync")
  sync(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: SyncAlertsDto,
  ) {
    return this.alertsService.sync(authContext, dto);
  }

  @Get("summary")
  summary(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.alertsService.summary(authContext);
  }

  @Get()
  list(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: AlertsQueryDto,
  ) {
    return this.alertsService.list(authContext, query);
  }

  @Get(":id")
  getOne(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.alertsService.getOne(authContext, id);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post(":id/assign")
  assign(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: AssignAlertDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.alertsService.assign(authContext, id, dto, extractMeta(req));
  }

  @Roles("OWNER", "ADMIN", "MANAGER", "ANALYST")
  @Post(":id/acknowledge")
  acknowledge(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: AlertNoteDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.alertsService.acknowledge(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post(":id/resolve")
  resolve(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: AlertNoteDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.alertsService.resolve(authContext, id, dto, extractMeta(req));
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post(":id/dismiss")
  dismiss(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: DismissAlertDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.alertsService.dismiss(authContext, id, dto, extractMeta(req));
  }
}
