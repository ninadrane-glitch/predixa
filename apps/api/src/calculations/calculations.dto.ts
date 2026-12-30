import {
  CALCULATION_RESULT_STATUSES,
  type CalculationResultStatus,
} from "@aii/shared";
import { IsBoolean, IsIn, IsISO8601, IsOptional, IsUUID } from "class-validator";
import { ListQueryDto } from "../common/pagination.dto.js";

export class RunCalculationsDto {
  @IsOptional()
  @IsISO8601()
  asOfDate?: string;

  @IsOptional()
  @IsUUID()
  skuId?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsBoolean()
  processSync?: boolean;

  @IsOptional()
  @IsBoolean()
  forceAsync?: boolean;
}

export class CalculationResultQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(CALCULATION_RESULT_STATUSES)
  status?: CalculationResultStatus;

  @IsOptional()
  @IsUUID()
  skuId?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;
}
