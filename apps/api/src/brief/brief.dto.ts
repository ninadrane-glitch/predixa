import { IsIn } from "class-validator";
import { SCREEN_BRIEF_TARGETS } from "@aii/shared";
import type { ScreenBriefTarget } from "@aii/shared";

export class ExplainScreenDto {
  @IsIn(SCREEN_BRIEF_TARGETS)
  screen!: ScreenBriefTarget;
}
