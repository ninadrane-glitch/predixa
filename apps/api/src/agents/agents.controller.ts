import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { AGENT_KEYS, type AgentKey } from "@aii/shared";
import { CurrentAuth, Public, Roles, SkipCsrf } from "../auth/auth.decorators.js";
import type {
  AuthenticatedContext,
  RequestMeta,
  RequestWithAuth,
} from "../auth/auth.types.js";
import { RateLimit } from "../common/rate-limit.guard.js";
import { AgentRunsQueryDto, UpdateAgentSettingsDto } from "./agents.dto.js";
import { AgentsService } from "./agents.service.js";

const AGENT_KEY_ENUM = Object.fromEntries(AGENT_KEYS.map((k) => [k, k])) as Record<
  AgentKey,
  AgentKey
>;

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("agents")
export class AgentsController {
  constructor(@Inject(AgentsService) private readonly agentsService: AgentsService) {}

  @Get()
  overview(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.agentsService.overview(authContext);
  }

  @Get("runs")
  listRuns(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: AgentRunsQueryDto,
  ) {
    return this.agentsService.listRuns(authContext, query);
  }

  @Get("runs/:id")
  getRun(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.agentsService.getRun(authContext, id);
  }

  /** Starts every agent. The work continues after the response. */
  @Roles("OWNER", "ADMIN", "MANAGER")
  @HttpCode(HttpStatus.ACCEPTED)
  @Post("workflows")
  startWorkflow(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Req() req: RequestWithAuth,
  ) {
    return this.agentsService.startWorkflow(authContext, extractMeta(req));
  }

  /** `id` is the failed agent run, not the workflow it belonged to. */
  @Roles("OWNER", "ADMIN", "MANAGER")
  @HttpCode(HttpStatus.ACCEPTED)
  @Post("runs/:id/retry")
  retry(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuth,
  ) {
    return this.agentsService.retry(authContext, id, extractMeta(req));
  }

  @Roles("OWNER", "ADMIN")
  @Patch(":key/settings")
  updateSettings(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("key", new ParseEnumPipe(AGENT_KEY_ENUM)) key: AgentKey,
    @Body() dto: UpdateAgentSettingsDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.agentsService.updateSettings(authContext, key, dto, extractMeta(req));
  }

  /**
   * Called by an external scheduler, because a sleeping free-tier server cannot
   * wake itself. Authenticated by a shared secret; it accepts no organization
   * and returns no customer data.
   */
  @Public()
  @SkipCsrf()
  @RateLimit({ limit: 20, windowSeconds: 60, keyPrefix: "agents-cron" })
  @HttpCode(HttpStatus.ACCEPTED)
  @Post("schedules/run-due")
  runDue(@Headers("x-cron-secret") secret: string | undefined) {
    return this.agentsService.runDueSchedules(secret);
  }
}
