import {
  ALIAS_MAPPING_METHODS,
  ALIAS_MAPPING_STATUSES,
  DATASET_TYPES,
  DATE_INTERPRETATIONS,
  POOL_RELATIONSHIPS,
  QUANTITY_FIELD_MEANINGS,
  RECONCILIATION_CONFLICT_STATUSES,
  RECONCILIATION_STATUSES,
  REPORT_GRANULARITIES,
  SOURCE_SYSTEM_TYPES,
  type AliasMappingMethod,
  type AliasMappingStatus,
  type DatasetType,
  type DateInterpretation,
  type PoolRelationship,
  type QuantityFieldMeaning,
  type ReconciliationConflictStatus,
  type ReconciliationStatus,
  type ReportGranularity,
  type SourceSystemType,
} from "@aii/shared";
import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { ListQueryDto } from "../common/pagination.dto.js";

export class CreateSourceSystemDto {
  @IsString()
  @MinLength(2)
  @MaxLength(48)
  code!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsIn(SOURCE_SYSTEM_TYPES)
  type!: SourceSystemType;
}

export class AliasListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(ALIAS_MAPPING_STATUSES)
  status?: AliasMappingStatus;

  @IsOptional()
  @IsUUID()
  sourceSystemId?: string;
}

export class CreateSkuAliasDto {
  @IsOptional()
  @IsUUID()
  skuId?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  externalCode!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  externalName?: string;

  @IsOptional()
  @IsUUID()
  sourceSystemId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  channel?: string;

  @IsOptional()
  @IsIn(ALIAS_MAPPING_STATUSES)
  status?: AliasMappingStatus;

  @IsOptional()
  @IsIn(ALIAS_MAPPING_METHODS)
  mappingMethod?: AliasMappingMethod;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateSkuAliasDto {
  @IsOptional()
  @IsUUID()
  skuId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  externalName?: string;

  @IsIn(ALIAS_MAPPING_STATUSES)
  status!: AliasMappingStatus;

  @IsOptional()
  @IsIn(ALIAS_MAPPING_METHODS)
  mappingMethod?: AliasMappingMethod;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class CreateWarehouseAliasDto {
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  externalCode!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  externalName?: string;

  @IsOptional()
  @IsUUID()
  sourceSystemId?: string;

  @IsOptional()
  @IsIn(ALIAS_MAPPING_STATUSES)
  status?: AliasMappingStatus;

  @IsOptional()
  @IsIn(ALIAS_MAPPING_METHODS)
  mappingMethod?: AliasMappingMethod;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateWarehouseAliasDto {
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  externalName?: string;

  @IsIn(ALIAS_MAPPING_STATUSES)
  status!: AliasMappingStatus;

  @IsOptional()
  @IsIn(ALIAS_MAPPING_METHODS)
  mappingMethod?: AliasMappingMethod;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpsertSourceOwnershipRuleDto {
  @IsUUID()
  sourceSystemId!: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsIn(DATASET_TYPES)
  datasetType!: DatasetType;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  priority!: number;

  @IsBoolean()
  isPrimary!: boolean;

  @IsIn(REPORT_GRANULARITIES)
  reportGranularity!: ReportGranularity;

  @IsIn(QUANTITY_FIELD_MEANINGS)
  quantityFieldMeaning!: QuantityFieldMeaning;

  @IsString()
  @MinLength(2)
  @MaxLength(64)
  snapshotTimezone!: string;

  @IsIn(DATE_INTERPRETATIONS)
  dateInterpretation!: DateInterpretation;

  @IsBoolean()
  includesReservedQty!: boolean;

  @IsBoolean()
  includesBlockedQty!: boolean;

  @IsBoolean()
  includesDamagedQty!: boolean;

  @IsBoolean()
  includesInTransitQty!: boolean;

  @IsIn(POOL_RELATIONSHIPS)
  poolRelationship!: PoolRelationship;

  @IsOptional()
  @IsUUID()
  relatedSourceSystemId?: string;

  @IsOptional()
  @IsBoolean()
  autoResolveConflicts?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class ReconciliationRunDto {
  @IsOptional()
  @IsUUID()
  skuId?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsIn(["MANUAL", "REPROCESS"])
  triggerType?: "MANUAL" | "REPROCESS";
}

export class PositionListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(RECONCILIATION_STATUSES)
  status?: ReconciliationStatus;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsUUID()
  skuId?: string;
}

export class ConflictListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(RECONCILIATION_CONFLICT_STATUSES)
  status?: ReconciliationConflictStatus;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;
}

export class ResolveConflictDto {
  @IsIn(["SELECT_SOURCE", "MANUAL_OVERRIDE", "DISMISS"])
  action!: "SELECT_SOURCE" | "MANUAL_OVERRIDE" | "DISMISS";

  @IsOptional()
  @IsUUID()
  selectedSnapshotId?: string;

  @IsOptional()
  @IsUUID()
  selectedSourceSystemId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  manualOverrideAvailableQty?: number;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class RawRecordListQueryDto {
  @IsOptional()
  @IsUUID()
  importJobId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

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

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === "true")
  @IsBoolean()
  onlyUnmapped?: boolean;
}
