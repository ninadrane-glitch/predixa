import { Controller, Get, Inject } from "@nestjs/common";
import { CurrentAuth } from "../auth/auth.decorators.js";
import type { AuthenticatedContext } from "../auth/auth.types.js";
import { DataReadinessService } from "./data-readiness.service.js";

@Controller("data-readiness")
export class DataReadinessController {
  constructor(
    @Inject(DataReadinessService)
    private readonly dataReadinessService: DataReadinessService,
  ) {}

  @Get()
  getReadiness(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.dataReadinessService.getReadiness(authContext);
  }
}
