import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import type { OnboardingStatePayload } from "@aii/shared";
import { CurrentAuth, Roles } from "../auth/auth.decorators.js";
import type {
  AuthenticatedContext,
  RequestMeta,
  RequestWithAuth,
} from "../auth/auth.types.js";
import { SaveOnboardingProgressDto } from "./onboarding.dto.js";
import { OnboardingService } from "./onboarding.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("onboarding")
export class OnboardingController {
  constructor(
    @Inject(OnboardingService)
    private readonly onboardingService: OnboardingService,
  ) {}

  @Get()
  async getState(
    @CurrentAuth() authContext: AuthenticatedContext,
  ): Promise<OnboardingStatePayload> {
    return this.onboardingService.getState(authContext);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Put("progress")
  async saveProgress(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: SaveOnboardingProgressDto,
    @Req() req: RequestWithAuth,
  ): Promise<OnboardingStatePayload> {
    return this.onboardingService.saveProgress(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @HttpCode(HttpStatus.OK)
  @Post("complete")
  async complete(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: SaveOnboardingProgressDto,
    @Req() req: RequestWithAuth,
  ): Promise<OnboardingStatePayload> {
    return this.onboardingService.completeOnboarding(
      authContext,
      dto,
      extractMeta(req),
    );
  }
}
