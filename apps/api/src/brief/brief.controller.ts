import { Body, Controller, Inject, Post } from "@nestjs/common";
import { CurrentAuth } from "../auth/auth.decorators.js";
import type { AuthenticatedContext } from "../auth/auth.types.js";
import { ExplainScreenDto } from "./brief.dto.js";
import { BriefService } from "./brief.service.js";

@Controller()
export class BriefController {
  constructor(
    @Inject(BriefService)
    private readonly briefService: BriefService,
  ) {}

  /**
   * Plain-English read-out of an intelligence screen. POST because it may call
   * an external model: it runs only when the reader asks for it, never on page
   * load. Any authenticated member of the organization may request a brief; the
   * numbers are the same read-only figures the screen already shows them.
   */
  @Post("ai/screen-brief")
  explainScreen(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: ExplainScreenDto,
  ) {
    return this.briefService.explainScreen(authContext, dto.screen);
  }
}
