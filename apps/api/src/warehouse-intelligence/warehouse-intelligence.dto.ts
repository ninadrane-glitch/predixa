import {
  TRANSFER_FEASIBILITY_STATUSES,
  TRANSFER_STATUSES,
  TRANSFER_WORKFLOW_STATUSES,
  type TransferFeasibilityStatus,
  type TransferStatus,
  type TransferWorkflowStatus,
} from "@aii/shared";
import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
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
  MinLength,
} from "class-validator";
import { ListQueryDto } from "../common/pagination.dto.js";

export class WarehouseComparisonQueryDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === "true")
  @IsBoolean()
  onlyShortages?: boolean;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === "true")
  @IsBoolean()
  onlySurplus?: boolean;
}

export class UpsertTransferLaneDto {
  @IsUUID()
  sourceWarehouseId!: string;

  @IsUUID()
  destinationWarehouseId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  transitDays?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  transferCostPerUnit?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  fixedTransferCost?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  packSize?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  minTransferQty?: number | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

export class UpsertWarehouseRestrictionDto {
  @IsUUID()
  skuId!: string;

  @IsUUID()
  warehouseId!: string;

  @IsBoolean()
  isTransferOutAllowed!: boolean;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  minTransferReserveUnits!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  transferPackSize?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  minTransferQty?: number | null;
}

export class RunWarehouseIntelligenceDto {
  @IsOptional()
  @IsISO8601()
  asOfDate?: string;
}

export class TransferRecommendationQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(TRANSFER_WORKFLOW_STATUSES)
  workflowStatus?: TransferWorkflowStatus;

  @IsOptional()
  @IsIn(TRANSFER_FEASIBILITY_STATUSES)
  feasibilityStatus?: TransferFeasibilityStatus;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsUUID()
  skuId?: string;
}

export class ReviewRecommendationDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class EditRecommendationQtyDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  editedQty!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ApproveRecommendationDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RejectRecommendationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  note!: string;
}

export class AssignRecommendationDto {
  @IsUUID()
  assigneeUserId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CreateTransferDraftDto {
  @IsOptional()
  @IsISO8601()
  expectedArrivalDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class TransferListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(TRANSFER_STATUSES)
  status?: TransferStatus;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;
}

export class DispatchTransferDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  shippedQty?: number;

  @IsOptional()
  @IsISO8601()
  expectedArrivalDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class RecordTransferReceiptDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  receivedQty!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  damagedQty?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  discrepancyReason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class RecordTransferDiscrepancyDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  discrepancyQty!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  damagedQty?: number;

  @IsString()
  @MinLength(2)
  @MaxLength(500)
  discrepancyReason!: string;
}

export class CancelTransferDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason?: string;
}
