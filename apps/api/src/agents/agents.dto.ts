import { IsBoolean, IsInt, IsOptional, Max, Min, ValidateIf } from "class-validator";
import { Type } from "class-transformer";

export class AgentRunsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  pageSize?: number;
}

export class UpdateAgentSettingsDto {
  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  /** Hour of the daily refresh in the organization's timezone; null turns it off. */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(0)
  @Max(23)
  dailyHour?: number | null;
}
