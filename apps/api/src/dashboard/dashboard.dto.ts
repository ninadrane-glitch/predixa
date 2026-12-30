import {
  RECOMMENDATION_LIFECYCLE_STATUSES,
  type RecommendationLifecycleStatus,
} from "@aii/shared";
import { Transform, Type } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from "class-validator";

const emptyToUndefined = ({ value }: { value: unknown }) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

export class DashboardOverviewQueryDto {
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsISO8601()
  startDate?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsISO8601()
  endDate?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  skuId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(60)
  channel?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(RECOMMENDATION_LIFECYCLE_STATUSES)
  recommendationStatus?: RecommendationLifecycleStatus;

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
