import {
  COST_BASIS_PREFERENCES,
  EXCESS_ACTION_TYPES,
  EXCESS_CLASSIFICATIONS,
  INVENTORY_AGE_BUCKETS,
  type CostBasisPreference,
  type ExcessActionType,
  type ExcessClassification,
  type InventoryAgeBucket,
} from "@aii/shared";
import { Transform } from "class-transformer";
import {
  IsBoolean,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";
import { ListQueryDto } from "../common/pagination.dto.js";

export class RunExcessAnalysisDto {
  @IsOptional()
  @IsIn(COST_BASIS_PREFERENCES)
  costBasisPreference?: CostBasisPreference;

  @IsOptional()
  @IsISO8601()
  asOfDate?: string;
}

export class ExcessDashboardQueryDto {
  @IsOptional()
  @IsIn(["AVAILABLE", "ON_HAND"])
  quantityBasis?: "AVAILABLE" | "ON_HAND";

  @IsOptional()
  @IsIn(COST_BASIS_PREFERENCES)
  costBasisPreference?: CostBasisPreference;
}

export class ExcessItemsQueryDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsIn(EXCESS_CLASSIFICATIONS)
  classification?: ExcessClassification;

  @IsOptional()
  @IsIn(INVENTORY_AGE_BUCKETS)
  ageBucket?: InventoryAgeBucket;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === "true")
  @IsBoolean()
  decliningOnly?: boolean;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === "true")
  @IsBoolean()
  missingCostOnly?: boolean;
}

export class RecordExcessDecisionDto {
  @IsIn(EXCESS_ACTION_TYPES)
  actionType!: ExcessActionType;

  @IsIn(["REVIEWED", "ACCEPTED", "DISMISSED"])
  decision!: "REVIEWED" | "ACCEPTED" | "DISMISSED";

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
