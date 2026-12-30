import {
  PO_STATUSES,
  PO_WORKFLOW_STAGES,
  TRANSFER_WORKFLOW_STATUSES,
  type PoStatus,
  type PoWorkflowStage,
  type TransferWorkflowStatus,
} from "@aii/shared";
import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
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

export class RunPurchasePlanningDto {
  @IsOptional()
  @IsISO8601()
  asOfDate?: string;
}

export class PurchaseRecommendationQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(TRANSFER_WORKFLOW_STATUSES)
  workflowStatus?: TransferWorkflowStatus;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsUUID()
  supplierId?: string;
}

export class PurchaseReviewDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class EditPurchaseQtyDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  editedQty!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ChangePurchaseSupplierDto {
  @IsUUID()
  supplierId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ApprovePurchaseDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RejectPurchaseDto {
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  note!: string;
}

export class CreatePoDraftDto {
  @IsOptional()
  @IsISO8601()
  expectedDeliveryDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class PurchaseOrderQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(PO_STATUSES)
  status?: PoStatus;

  @IsOptional()
  @IsIn(PO_WORKFLOW_STAGES)
  workflowStage?: PoWorkflowStage;

  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === "true")
  @IsBoolean()
  overdueOnly?: boolean;
}

export class MarkPoRaisedDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class ConfirmPoDto {
  @IsOptional()
  @IsISO8601()
  expectedDeliveryDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class DispatchPoDto {
  @IsOptional()
  @IsISO8601()
  expectedDeliveryDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class RecordPoReceiptDto {
  @IsOptional()
  @IsUUID()
  purchaseOrderItemId?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  receiptNumber!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  acceptedQty!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  damagedQty?: number;

  @IsOptional()
  @IsISO8601()
  receivedAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class CancelPoDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
