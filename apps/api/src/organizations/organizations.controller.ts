import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { AUTH_COOKIE_NAMES, type AuthUserProfile } from "@aii/shared";
import type { Response } from "express";
import { CurrentAuth, Roles } from "../auth/auth.decorators.js";
import type {
  AuthenticatedContext,
  RequestMeta,
  RequestWithAuth,
} from "../auth/auth.types.js";
import { setAuthCookies } from "../auth/cookie.util.js";
import {
  AcceptInvitationDto,
  CreateInvitationDto,
  CreateOrganizationDto,
  SwitchOrganizationDto,
  UpdateMemberRoleDto,
  UpdateOrganizationSettingsDto,
} from "./organizations.dto.js";
import { OrganizationsService } from "./organizations.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("organizations")
export class OrganizationsController {
  constructor(
    @Inject(OrganizationsService)
    private readonly organizationsService: OrganizationsService,
  ) {}

  @Post()
  async createOrganization(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: CreateOrganizationDto,
    @Req() req: RequestWithAuth,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: AuthUserProfile; csrfToken: string }> {
    const session = await this.organizationsService.createOrganization(
      authContext,
      dto,
      extractMeta(req),
    );
    const csrfToken = setAuthCookies(
      res,
      session.accessToken,
      session.refreshToken,
      req.cookies?.[AUTH_COOKIE_NAMES.CSRF],
    );
    return { user: session.profile, csrfToken };
  }

  @HttpCode(HttpStatus.OK)
  @Post("switch")
  async switchOrganization(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: SwitchOrganizationDto,
    @Req() req: RequestWithAuth,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: AuthUserProfile; csrfToken: string }> {
    const session = await this.organizationsService.switchOrganization(
      authContext,
      dto.organizationId,
      extractMeta(req),
    );
    const csrfToken = setAuthCookies(
      res,
      session.accessToken,
      session.refreshToken,
      req.cookies?.[AUTH_COOKIE_NAMES.CSRF],
    );
    return { user: session.profile, csrfToken };
  }

  @Get("current")
  async getCurrent(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.organizationsService.getActiveOrganization(authContext);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Patch("current")
  async updateSettings(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: UpdateOrganizationSettingsDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.organizationsService.updateSettings(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Get("members")
  async listMembers(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.organizationsService.listMembers(authContext);
  }

  @Roles("OWNER", "ADMIN")
  @Patch("members/:memberId/role")
  async updateMemberRole(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("memberId", new ParseUUIDPipe()) memberId: string,
    @Body() dto: UpdateMemberRoleDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.organizationsService.updateMemberRole(
      authContext,
      memberId,
      dto.role,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN")
  @Post("invitations")
  async createInvitation(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: CreateInvitationDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.organizationsService.createInvitation(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN")
  @Get("invitations")
  async listInvitations(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.organizationsService.listInvitations(authContext);
  }

  @HttpCode(HttpStatus.OK)
  @Post("invitations/accept")
  async acceptInvitation(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: AcceptInvitationDto,
    @Req() req: RequestWithAuth,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: AuthUserProfile; csrfToken: string }> {
    const session = await this.organizationsService.acceptInvitation(
      authContext,
      dto.token,
      extractMeta(req),
    );
    const csrfToken = setAuthCookies(
      res,
      session.accessToken,
      session.refreshToken,
      req.cookies?.[AUTH_COOKIE_NAMES.CSRF],
    );
    return { user: session.profile, csrfToken };
  }

  @Roles("OWNER", "ADMIN")
  @Get("audit-logs")
  async listAuditLogs(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.organizationsService.listAuditLogs(authContext);
  }
}
