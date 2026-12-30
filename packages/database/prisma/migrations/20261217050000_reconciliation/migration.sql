-- Stage 6: Data Reconciliation, SKU & Warehouse Aliases, Source Ownership, Raw Record Preservation, and Conflicts

CREATE TYPE "AliasMappingStatus" AS ENUM ('UNMAPPED', 'PENDING_CONFIRMATION', 'CONFIRMED', 'REJECTED');
CREATE TYPE "AliasMappingMethod" AS ENUM ('MANUAL', 'EXACT_CODE', 'IMPORT_DISCOVERED', 'BARCODE_MATCH', 'NAME_CANDIDATE');
CREATE TYPE "AliasConfidence" AS ENUM ('HIGH', 'MEDIUM', 'LOW', 'UNCERTAIN');
CREATE TYPE "ReportGranularity" AS ENUM ('FULL_SNAPSHOT', 'MOVEMENT_DELTA');
CREATE TYPE "QuantityFieldMeaning" AS ENUM ('STANDARD_BUCKETS', 'AVAILABLE_ONLY', 'ON_HAND_ONLY', 'SELLABLE_PLUS_RESERVED', 'PHYSICAL_EXACT');
CREATE TYPE "DateInterpretation" AS ENUM ('EXACT_TIMESTAMP', 'END_OF_DAY', 'START_OF_DAY');
CREATE TYPE "PoolRelationship" AS ENUM ('OVERLAPPING_POOL', 'SEPARATE_POOL', 'MIRRORED_POOL');
CREATE TYPE "ReconciliationStatus" AS ENUM ('RECONCILED', 'RULE_RESOLVED_CONFLICT', 'CONFLICT_UNRESOLVED', 'MANUALLY_RESOLVED', 'UNAVAILABLE');
CREATE TYPE "ReconciliationConflictStatus" AS ENUM ('OPEN', 'RESOLVED_BY_RULE', 'RESOLVED_MANUALLY', 'DISMISSED');

-- Extend source_ownership_rules
ALTER TABLE "source_ownership_rules"
  ADD COLUMN "warehouseId" UUID,
  ADD COLUMN "scopeKey" TEXT NOT NULL DEFAULT 'ALL',
  ADD COLUMN "reportGranularity" "ReportGranularity" NOT NULL DEFAULT 'FULL_SNAPSHOT',
  ADD COLUMN "quantityFieldMeaning" "QuantityFieldMeaning" NOT NULL DEFAULT 'STANDARD_BUCKETS',
  ADD COLUMN "snapshotTimezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  ADD COLUMN "dateInterpretation" "DateInterpretation" NOT NULL DEFAULT 'EXACT_TIMESTAMP',
  ADD COLUMN "includesReservedQty" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "includesBlockedQty" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "includesDamagedQty" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "includesInTransitQty" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "poolRelationship" "PoolRelationship" NOT NULL DEFAULT 'OVERLAPPING_POOL',
  ADD COLUMN "relatedSourceSystemId" UUID,
  ADD COLUMN "autoResolveConflicts" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "notes" TEXT,
  ADD COLUMN "updatedByUserId" UUID;

UPDATE "source_ownership_rules"
  SET "scopeKey" = COALESCE("warehouseId"::text, 'ALL');

DROP INDEX IF EXISTS "source_ownership_rules_organizationId_sourceSystemId_datasetType_key";
CREATE UNIQUE INDEX "source_ownership_rules_organizationId_sourceSystemId_datasetType_scopeKey_key"
  ON "source_ownership_rules"("organizationId", "sourceSystemId", "datasetType", "scopeKey");
CREATE INDEX "source_ownership_rules_organizationId_datasetType_isActive_idx"
  ON "source_ownership_rules"("organizationId", "datasetType", "isActive");

ALTER TABLE "source_ownership_rules"
  ADD CONSTRAINT "source_ownership_rules_organizationId_warehouseId_fkey"
  FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "source_ownership_rules"
  ADD CONSTRAINT "source_ownership_rules_organizationId_relatedSourceSystemId_fkey"
  FOREIGN KEY ("organizationId", "relatedSourceSystemId") REFERENCES "source_systems"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "source_ownership_rules"
  ADD CONSTRAINT "source_ownership_rules_updatedByUserId_fkey"
  FOREIGN KEY ("updatedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Extend sku_aliases
ALTER TABLE "sku_aliases" DROP CONSTRAINT IF EXISTS "sku_aliases_organizationId_skuId_fkey";
ALTER TABLE "sku_aliases" ALTER COLUMN "skuId" DROP NOT NULL;
ALTER TABLE "sku_aliases"
  ADD COLUMN "sourceScopeKey" TEXT NOT NULL DEFAULT 'GLOBAL',
  ADD COLUMN "externalName" TEXT,
  ADD COLUMN "status" "AliasMappingStatus" NOT NULL DEFAULT 'CONFIRMED',
  ADD COLUMN "mappingMethod" "AliasMappingMethod" NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "confidence" "AliasConfidence" NOT NULL DEFAULT 'HIGH',
  ADD COLUMN "confidenceScore" DECIMAL(5,4),
  ADD COLUMN "notes" TEXT,
  ADD COLUMN "confirmedByUserId" UUID,
  ADD COLUMN "confirmedAt" TIMESTAMPTZ(6),
  ADD COLUMN "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "sku_aliases"
  SET "sourceScopeKey" = COALESCE("sourceSystemId"::text, 'GLOBAL');

DROP INDEX IF EXISTS "sku_aliases_organizationId_aliasCode_key";
CREATE UNIQUE INDEX "sku_aliases_organizationId_sourceScopeKey_aliasCode_key"
  ON "sku_aliases"("organizationId", "sourceScopeKey", "aliasCode");
CREATE INDEX "sku_aliases_organizationId_status_idx"
  ON "sku_aliases"("organizationId", "status");

ALTER TABLE "sku_aliases"
  ADD CONSTRAINT "sku_aliases_organizationId_skuId_fkey"
  FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "sku_aliases"
  ADD CONSTRAINT "sku_aliases_confirmedByUserId_fkey"
  FOREIGN KEY ("confirmedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Create warehouse_aliases
CREATE TABLE "warehouse_aliases" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "warehouseId" UUID,
  "sourceSystemId" UUID,
  "sourceScopeKey" TEXT NOT NULL DEFAULT 'GLOBAL',
  "externalCode" TEXT NOT NULL,
  "externalName" TEXT,
  "status" "AliasMappingStatus" NOT NULL DEFAULT 'CONFIRMED',
  "mappingMethod" "AliasMappingMethod" NOT NULL DEFAULT 'MANUAL',
  "confidence" "AliasConfidence" NOT NULL DEFAULT 'HIGH',
  "confidenceScore" DECIMAL(5,4),
  "notes" TEXT,
  "confirmedByUserId" UUID,
  "confirmedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "warehouse_aliases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "warehouse_aliases_organizationId_sourceScopeKey_externalCode_key" ON "warehouse_aliases"("organizationId", "sourceScopeKey", "externalCode");
CREATE UNIQUE INDEX "warehouse_aliases_organizationId_id_key" ON "warehouse_aliases"("organizationId", "id");
CREATE INDEX "warehouse_aliases_organizationId_warehouseId_idx" ON "warehouse_aliases"("organizationId", "warehouseId");
CREATE INDEX "warehouse_aliases_organizationId_status_idx" ON "warehouse_aliases"("organizationId", "status");

ALTER TABLE "warehouse_aliases" ADD CONSTRAINT "warehouse_aliases_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "warehouse_aliases" ADD CONSTRAINT "warehouse_aliases_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "warehouse_aliases" ADD CONSTRAINT "warehouse_aliases_organizationId_sourceSystemId_fkey" FOREIGN KEY ("organizationId", "sourceSystemId") REFERENCES "source_systems"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "warehouse_aliases" ADD CONSTRAINT "warehouse_aliases_confirmedByUserId_fkey" FOREIGN KEY ("confirmedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Create raw_import_records
CREATE TABLE "raw_import_records" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "importJobId" UUID NOT NULL,
  "sourceSystemId" UUID,
  "datasetType" "DatasetType" NOT NULL,
  "rowNumber" INTEGER NOT NULL,
  "externalSkuCode" TEXT,
  "externalSkuName" TEXT,
  "externalWarehouseCode" TEXT,
  "externalWarehouseName" TEXT,
  "rawTimestampText" TEXT,
  "rawPayloadJson" JSONB NOT NULL,
  "rowChecksum" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "raw_import_records_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "raw_import_records_organizationId_importJobId_rowNumber_key" ON "raw_import_records"("organizationId", "importJobId", "rowNumber");
CREATE UNIQUE INDEX "raw_import_records_organizationId_id_key" ON "raw_import_records"("organizationId", "id");
CREATE INDEX "raw_import_records_organizationId_datasetType_externalSkuCode_idx" ON "raw_import_records"("organizationId", "datasetType", "externalSkuCode");
CREATE INDEX "raw_import_records_organizationId_datasetType_externalWarehouse_idx" ON "raw_import_records"("organizationId", "datasetType", "externalWarehouseCode");

ALTER TABLE "raw_import_records" ADD CONSTRAINT "raw_import_records_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "raw_import_records" ADD CONSTRAINT "raw_import_records_organizationId_importJobId_fkey" FOREIGN KEY ("organizationId", "importJobId") REFERENCES "import_jobs"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "raw_import_records" ADD CONSTRAINT "raw_import_records_organizationId_sourceSystemId_fkey" FOREIGN KEY ("organizationId", "sourceSystemId") REFERENCES "source_systems"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Create reconciliation_runs
CREATE TABLE "reconciliation_runs" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "triggeredByUserId" UUID,
  "triggerType" TEXT NOT NULL DEFAULT 'MANUAL',
  "status" TEXT NOT NULL DEFAULT 'COMPLETED',
  "totalPositionsEvaluated" INTEGER NOT NULL DEFAULT 0,
  "reconciledCount" INTEGER NOT NULL DEFAULT 0,
  "ruleResolvedCount" INTEGER NOT NULL DEFAULT 0,
  "openConflictCount" INTEGER NOT NULL DEFAULT 0,
  "manuallyResolvedCount" INTEGER NOT NULL DEFAULT 0,
  "unavailableCount" INTEGER NOT NULL DEFAULT 0,
  "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "reconciliation_runs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "reconciliation_runs_organizationId_id_key" ON "reconciliation_runs"("organizationId", "id");
CREATE INDEX "reconciliation_runs_organizationId_createdAt_idx" ON "reconciliation_runs"("organizationId", "createdAt");

ALTER TABLE "reconciliation_runs" ADD CONSTRAINT "reconciliation_runs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reconciliation_runs" ADD CONSTRAINT "reconciliation_runs_triggeredByUserId_fkey" FOREIGN KEY ("triggeredByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Create reconciled_inventory_positions
CREATE TABLE "reconciled_inventory_positions" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "runId" UUID,
  "skuId" UUID NOT NULL,
  "warehouseId" UUID NOT NULL,
  "onHandQty" INTEGER,
  "reservedQty" INTEGER,
  "damagedQty" INTEGER,
  "blockedQty" INTEGER,
  "availableQty" INTEGER,
  "inTransitQty" INTEGER,
  "status" "ReconciliationStatus" NOT NULL,
  "authoritativeSourceSystemId" UUID,
  "authoritativeSnapshotId" UUID,
  "ruleExplanation" TEXT NOT NULL,
  "provenanceJson" JSONB NOT NULL,
  "reconciledAt" TIMESTAMPTZ(6) NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "reconciled_inventory_positions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "reconciled_inventory_positions_organizationId_skuId_warehouseId_key" ON "reconciled_inventory_positions"("organizationId", "skuId", "warehouseId");
CREATE UNIQUE INDEX "reconciled_inventory_positions_organizationId_id_key" ON "reconciled_inventory_positions"("organizationId", "id");
CREATE INDEX "reconciled_inventory_positions_organizationId_status_idx" ON "reconciled_inventory_positions"("organizationId", "status");

ALTER TABLE "reconciled_inventory_positions" ADD CONSTRAINT "reconciled_inventory_positions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reconciled_inventory_positions" ADD CONSTRAINT "reconciled_inventory_positions_organizationId_runId_fkey" FOREIGN KEY ("organizationId", "runId") REFERENCES "reconciliation_runs"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "reconciled_inventory_positions" ADD CONSTRAINT "reconciled_inventory_positions_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "reconciled_inventory_positions" ADD CONSTRAINT "reconciled_inventory_positions_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "reconciled_inventory_positions" ADD CONSTRAINT "reconciled_inventory_positions_organizationId_authoritativeSource_fkey" FOREIGN KEY ("organizationId", "authoritativeSourceSystemId") REFERENCES "source_systems"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "reconciled_inventory_positions" ADD CONSTRAINT "reconciled_inventory_positions_organizationId_authoritativeSnapshot_fkey" FOREIGN KEY ("organizationId", "authoritativeSnapshotId") REFERENCES "inventory_snapshots"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Create reconciliation_conflicts
CREATE TABLE "reconciliation_conflicts" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "runId" UUID,
  "skuId" UUID NOT NULL,
  "warehouseId" UUID NOT NULL,
  "status" "ReconciliationConflictStatus" NOT NULL DEFAULT 'OPEN',
  "conflictHash" TEXT NOT NULL,
  "candidatesJson" JSONB NOT NULL,
  "selectedSourceSystemId" UUID,
  "selectedSnapshotId" UUID,
  "manualOverrideAvailableQty" INTEGER,
  "resolutionReason" TEXT,
  "resolvedByUserId" UUID,
  "resolvedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "reconciliation_conflicts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "reconciliation_conflicts_organizationId_skuId_warehouseId_key" ON "reconciliation_conflicts"("organizationId", "skuId", "warehouseId");
CREATE UNIQUE INDEX "reconciliation_conflicts_organizationId_id_key" ON "reconciliation_conflicts"("organizationId", "id");
CREATE INDEX "reconciliation_conflicts_organizationId_status_idx" ON "reconciliation_conflicts"("organizationId", "status");

ALTER TABLE "reconciliation_conflicts" ADD CONSTRAINT "reconciliation_conflicts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reconciliation_conflicts" ADD CONSTRAINT "reconciliation_conflicts_organizationId_runId_fkey" FOREIGN KEY ("organizationId", "runId") REFERENCES "reconciliation_runs"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "reconciliation_conflicts" ADD CONSTRAINT "reconciliation_conflicts_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "reconciliation_conflicts" ADD CONSTRAINT "reconciliation_conflicts_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "reconciliation_conflicts" ADD CONSTRAINT "reconciliation_conflicts_organizationId_selectedSourceSystemId_fkey" FOREIGN KEY ("organizationId", "selectedSourceSystemId") REFERENCES "source_systems"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "reconciliation_conflicts" ADD CONSTRAINT "reconciliation_conflicts_organizationId_selectedSnapshotId_fkey" FOREIGN KEY ("organizationId", "selectedSnapshotId") REFERENCES "inventory_snapshots"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "reconciliation_conflicts" ADD CONSTRAINT "reconciliation_conflicts_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
