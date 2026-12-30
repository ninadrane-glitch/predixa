import {
  IMPACT_MEASUREMENT_STAGES,
  RECOMMENDATION_TYPES,
  type ImpactMeasurementStage,
  type RecommendationType,
} from "@aii/shared";
import {
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";
import { ListQueryDto } from "../common/pagination.dto.js";

export class SyncOutcomesDto {
  @IsOptional()
  @IsISO8601()
  asOfDate?: string;
}

export class OutcomesQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(IMPACT_MEASUREMENT_STAGES)
  impactStage?: ImpactMeasurementStage;

  @IsOptional()
  @IsIn(RECOMMENDATION_TYPES)
  type?: RecommendationType;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  finalStatus?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;
}

export class UpdateOutcomeNotesDto {
  @IsOptional()
  @IsString()
  @MaxLength(1500)
  customerNotes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  customerEvidenceRef?: string;
}
