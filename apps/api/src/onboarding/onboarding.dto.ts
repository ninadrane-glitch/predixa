import { Type } from "class-transformer";
import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import {
  SAFETY_STOCK_METHODS,
  type SafetyStockMethod,
  SALES_CHANNELS,
  type SalesChannel,
} from "@aii/shared";

export class OnboardingBusinessProfileDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  businessName!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  industry!: string;

  @IsString()
  @Length(3, 3)
  currencyCode!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  timezone!: string;
}

export class OnboardingWarehouseDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(40)
  code!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  state?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;
}

export class OnboardingSupplierDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(40)
  code!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  skuCode?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  defaultLeadTimeDays?: number | null;
}

export class OnboardingPlanningPreferencesDto {
  @IsInt()
  @Min(1)
  @Max(60)
  defaultReviewPeriodDays!: number;

  @IsInt()
  @Min(7)
  @Max(365)
  targetStockCoverageDays!: number;

  @IsInt()
  @Min(0)
  @Max(90)
  defaultSafetyStockDays!: number;

  @IsIn(SAFETY_STOCK_METHODS)
  safetyStockMethod!: SafetyStockMethod;
}

export class SaveOnboardingProgressDto {
  @IsInt()
  @Min(1)
  @Max(6)
  onboardingStep!: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => OnboardingBusinessProfileDto)
  businessProfile?: OnboardingBusinessProfileDto;

  @IsOptional()
  @IsArray()
  @IsIn(SALES_CHANNELS, { each: true })
  salesChannels?: SalesChannel[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OnboardingWarehouseDto)
  warehouses?: OnboardingWarehouseDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OnboardingSupplierDto)
  suppliers?: OnboardingSupplierDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => OnboardingPlanningPreferencesDto)
  planningPreferences?: OnboardingPlanningPreferencesDto;
}
