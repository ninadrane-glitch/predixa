import {
  PRIORITY_BANDS,
  RECOMMENDATION_LIFECYCLE_STATUSES,
  RECOMMENDATION_TYPES,
  type PriorityBand,
  type RecommendationLifecycleStatus,
  type RecommendationType,
} from "@aii/shared";
import { Type } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { ListQueryDto } from "../common/pagination.dto.js";

export class RunRecommendationsDto {
  @IsOptional()
  @IsISO8601()
  asOfDate?: string;
}

export class RecommendationListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(RECOMMENDATION_TYPES)
  type?: RecommendationType;

  @IsOptional()
  @IsIn(PRIORITY_BANDS)
  priorityBand?: PriorityBand;

  @IsOptional()
  @IsIn(RECOMMENDATION_LIFECYCLE_STATUSES)
  lifecycleStatus?: RecommendationLifecycleStatus;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsUUID()
  skuId?: string;
}

export class LifecycleTransitionDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RejectCentralRecDto {
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  note!: string;
}

export class EditCentralRecDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  editedQty!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class AssignCentralRecDto {
  @IsUUID()
  assigneeUserId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CommentCentralRecDto {
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  comment!: string;
}
