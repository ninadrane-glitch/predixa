import {
  DATASET_TYPES,
  IMPORT_BATCH_STATUSES,
  SOURCE_SYSTEM_TYPES,
  type DatasetType,
  type ImportBatchStatus,
  type SourceSystemType,
} from "@aii/shared";
import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { ListQueryDto } from "../common/pagination.dto.js";

export class UploadImportDto {
  @IsOptional()
  @IsIn(DATASET_TYPES)
  datasetType?: DatasetType;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  sheetName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  sourceSystemName?: string;

  @IsOptional()
  @IsIn(SOURCE_SYSTEM_TYPES)
  sourceSystemType?: SourceSystemType;
}

/** Columns the person has not mapped yet, for which help is wanted. */
export class SuggestColumnsDto {
  @IsOptional()
  @IsIn(DATASET_TYPES)
  datasetType?: DatasetType;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  sheetName?: string;

  @IsArray()
  @ArrayMaxSize(60)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  headers!: string[];
}

export class AnalyzeImportDto {
  @IsOptional()
  @IsIn(DATASET_TYPES)
  datasetType?: DatasetType;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  sheetName?: string;

  @IsOptional()
  @IsUUID()
  importMappingId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  sourceSystemName?: string;

  @IsOptional()
  @IsIn(SOURCE_SYSTEM_TYPES)
  sourceSystemType?: SourceSystemType;

  @IsOptional()
  @IsObject()
  columnMap?: Record<string, string>;
}

export class ValidateImportDto {
  @IsIn(DATASET_TYPES)
  datasetType!: DatasetType;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  sheetName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  sourceSystemName?: string;

  @IsOptional()
  @IsIn(SOURCE_SYSTEM_TYPES)
  sourceSystemType?: SourceSystemType;

  @IsOptional()
  @IsISO8601()
  snapshotAt?: string;

  @IsObject()
  columnMap!: Record<string, string>;
}

export class ConfirmImportDto extends ValidateImportDto {
  @IsOptional()
  @IsBoolean()
  confirmAmbiguousMappings?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  saveMappingName?: string;

  @IsOptional()
  @IsBoolean()
  saveMappingAsDefault?: boolean;

  @IsOptional()
  @IsBoolean()
  processSync?: boolean;

  @IsOptional()
  @IsBoolean()
  forceAsync?: boolean;
}

export class RetryImportDto {
  @IsOptional()
  @IsBoolean()
  processSync?: boolean;
}

export class CreateSavedMappingDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @IsIn(DATASET_TYPES)
  datasetType!: DatasetType;

  @IsOptional()
  @IsIn(SOURCE_SYSTEM_TYPES)
  sourceSystemType?: SourceSystemType;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  sourceSystemName?: string;

  @IsObject()
  columnMap!: Record<string, string>;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class ImportListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(DATASET_TYPES)
  datasetType?: DatasetType;

  @IsOptional()
  @IsIn(IMPORT_BATCH_STATUSES)
  status?: ImportBatchStatus;
}

export class IssueListQueryDto {
  @IsOptional()
  @IsIn(["ERROR", "WARNING"])
  severity?: "ERROR" | "WARNING";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class FailedRowsQueryDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === "true")
  @IsBoolean()
  includeWarnings?: boolean;
}
