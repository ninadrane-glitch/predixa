import {
  ALERT_STATUSES,
  ALERT_TYPES,
  PRIORITY_BANDS,
  type InventoryAlertStatus,
  type InventoryAlertType,
  type PriorityBand,
} from "@aii/shared";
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
  MinLength,
} from "class-validator";
import { Type } from "class-transformer";
import { ListQueryDto } from "../common/pagination.dto.js";

export class SyncAlertsDto {
  @IsOptional()
  @IsISO8601()
  asOfDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  staleHoursThreshold?: number;
}

export class AlertsQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(ALERT_TYPES)
  alertType?: InventoryAlertType;

  @IsOptional()
  @IsIn(PRIORITY_BANDS)
  severity?: PriorityBand;

  @IsOptional()
  @IsIn(ALERT_STATUSES)
  status?: InventoryAlertStatus;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsUUID()
  skuId?: string;

  @IsOptional()
  @IsUUID()
  assignedToUserId?: string;
}

export class AssignAlertDto {
  @IsUUID()
  assigneeUserId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class AlertNoteDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class DismissAlertDto {
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason!: string;
}
