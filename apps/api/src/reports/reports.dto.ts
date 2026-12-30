import {
  REPORT_EXPORT_FORMATS,
  type ReportExportFormat,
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

export class ReportPreviewQueryDto {
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  skuId?: string;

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
  @IsString()
  @MaxLength(60)
  status?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  pageSize?: number;
}

export class ReportExportQueryDto extends ReportPreviewQueryDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.toUpperCase() : value,
  )
  @IsIn(REPORT_EXPORT_FORMATS)
  format?: ReportExportFormat;
}

export class MonitoringQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  staleHoursThreshold?: number;
}
