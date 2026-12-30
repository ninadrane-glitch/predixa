import {
  FORECAST_METHOD_CODES,
  ORG_ROLES,
  type ForecastMethodCode,
  type OrgRole,
  SAFETY_STOCK_METHODS,
  type SafetyStockMethod,
  SALES_CHANNELS,
  type SalesChannel,
} from "@aii/shared";
import { Type } from "class-transformer";
import {
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";

export class WeightedForecastWeightsDto {
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  ma7Weight!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  ma30Weight!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  ma60Weight!: number;
}

const INVITABLE_ROLES: OrgRole[] = ["ADMIN", "MANAGER", "ANALYST", "VIEWER"];

export class CreateOrganizationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currencyCode?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  timezone?: string;
}

export class SwitchOrganizationDto {
  @IsUUID()
  organizationId!: string;
}

export class CreateInvitationDto {
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @IsIn(INVITABLE_ROLES)
  role!: Exclude<OrgRole, "OWNER">;
}

export class AcceptInvitationDto {
  @IsString()
  @MinLength(16)
  @MaxLength(256)
  token!: string;
}

export class UpdateMemberRoleDto {
  @IsIn(ORG_ROLES)
  role!: OrgRole;
}

export class UpdateOrganizationSettingsDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  industry?: string;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currencyCode?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  timezone?: string;

  @IsOptional()
  @IsArray()
  @IsIn(SALES_CHANNELS, { each: true })
  salesChannels?: SalesChannel[];

  @IsOptional()
  @IsInt()
  @Min(7)
  @Max(90)
  minHistoryDaysForForecast?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(90)
  defaultSafetyStockDays?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  defaultReviewPeriodDays?: number;

  @IsOptional()
  @IsInt()
  @Min(7)
  @Max(365)
  targetStockCoverageDays?: number;

  @IsOptional()
  @IsIn(SAFETY_STOCK_METHODS)
  safetyStockMethod?: SafetyStockMethod;

  @IsOptional()
  @IsInt()
  @Min(30)
  @Max(365)
  excessCoverDaysThreshold?: number;

  @IsOptional()
  @IsInt()
  @Min(14)
  @Max(365)
  slowMovingWindowDays?: number;

  @IsOptional()
  @IsIn(FORECAST_METHOD_CODES)
  defaultForecastMethod?: ForecastMethodCode;

  @IsOptional()
  @IsInt()
  @Min(7)
  @Max(180)
  stockoutHorizonDays?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  stockoutHighRiskBufferPct?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => WeightedForecastWeightsDto)
  weightedForecastConfig?: WeightedForecastWeightsDto;
}
