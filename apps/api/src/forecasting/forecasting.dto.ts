import {
  CONFIDENCE_STATUSES,
  FORECAST_ACCURACY_STATUSES,
  FORECAST_METHOD_CODES,
  STOCKOUT_RISK_LABELS,
  type ConfidenceStatus,
  type ForecastAccuracyStatus,
  type ForecastMethodCode,
  type StockoutRiskLabel,
} from "@aii/shared";
import { Type } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { ListQueryDto } from "../common/pagination.dto.js";
import { WeightedForecastWeightsDto } from "../organizations/organizations.dto.js";

export class RunForecastingDto {
  @IsOptional()
  @IsIn(FORECAST_METHOD_CODES)
  method?: ForecastMethodCode;

  @IsOptional()
  @ValidateNested()
  @Type(() => WeightedForecastWeightsDto)
  weights?: WeightedForecastWeightsDto;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(180)
  planningHorizonDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  highRiskBufferPct?: number;

  @IsOptional()
  @IsUUID()
  skuId?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsISO8601()
  asOfDate?: string;
}

export class ForecastListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(["SKU", "WAREHOUSE"])
  level?: "SKU" | "WAREHOUSE";

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsIn(FORECAST_METHOD_CODES)
  method?: ForecastMethodCode;

  @IsOptional()
  @IsIn(CONFIDENCE_STATUSES)
  confidenceStatus?: ConfidenceStatus;
}

export class WarehouseActionsQueryDto {
  @IsOptional()
  @IsIn(FORECAST_METHOD_CODES)
  method?: ForecastMethodCode;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  /** Days of demand each warehouse should hold. 1–365. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  coverDays?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}

export class AccuracyListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(FORECAST_ACCURACY_STATUSES)
  status?: ForecastAccuracyStatus;

  @IsOptional()
  @IsIn(FORECAST_METHOD_CODES)
  method?: ForecastMethodCode;

  @IsOptional()
  @IsUUID()
  skuId?: string;
}

export class StockoutListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(STOCKOUT_RISK_LABELS)
  riskLabel?: StockoutRiskLabel;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;
}

export class SimulateStockoutDto {
  @IsUUID()
  skuId!: string;

  @IsUUID()
  warehouseId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  dailyDemandOverride?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-100)
  @Max(1000)
  demandGrowthPct?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  supplierLeadTimeDaysOverride?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(180)
  safetyStockDaysOverride?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(180)
  planningHorizonDaysOverride?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  hypotheticalInboundQty?: number;

  @IsOptional()
  @IsISO8601()
  hypotheticalInboundDate?: string;

  @IsOptional()
  @IsISO8601()
  asOfDate?: string;
}
