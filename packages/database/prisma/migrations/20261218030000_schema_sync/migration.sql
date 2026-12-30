-- DropIndex
DROP INDEX "source_ownership_rules_organizationId_sourceSystemId_dataset_ke";

-- AlterTable
ALTER TABLE "assistant_conversations" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "assistant_messages" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "excess_inventory_snapshots" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "inventory_alert_actions" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "inventory_calculation_results" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "recommendation_outcomes" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "reconciled_inventory_positions" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "reconciliation_conflicts" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "stockout_risk_snapshots" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "warehouse_transfer_lanes" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateIndex
CREATE UNIQUE INDEX "import_file_payloads_organizationId_importJobId_key" ON "import_file_payloads"("organizationId", "importJobId");

-- CreateIndex
CREATE UNIQUE INDEX "recommendation_outcomes_organizationId_recommendationId_key" ON "recommendation_outcomes"("organizationId", "recommendationId");

-- RenameForeignKey
ALTER TABLE "excess_inventory_snapshots" RENAME CONSTRAINT "excess_inventory_snapshots_org_sku_fkey" TO "excess_inventory_snapshots_organizationId_skuId_fkey";

-- RenameForeignKey
ALTER TABLE "excess_inventory_snapshots" RENAME CONSTRAINT "excess_inventory_snapshots_org_wh_fkey" TO "excess_inventory_snapshots_organizationId_warehouseId_fkey";

-- RenameForeignKey
ALTER TABLE "inventory_calculation_results" RENAME CONSTRAINT "inventory_calculation_results_organizationId_calculationRunId_f" TO "inventory_calculation_results_organizationId_calculationRu_fkey";

-- RenameForeignKey
ALTER TABLE "recommendations" RENAME CONSTRAINT "recommendations_org_transfer_fkey" TO "recommendations_organizationId_stockTransferId_fkey";

-- RenameForeignKey
ALTER TABLE "reconciled_inventory_positions" RENAME CONSTRAINT "reconciled_inventory_positions_organizationId_authoritativeSnap" TO "reconciled_pos_auth_snap_fk";

-- RenameForeignKey
ALTER TABLE "reconciled_inventory_positions" RENAME CONSTRAINT "reconciled_inventory_positions_organizationId_authoritativeSour" TO "reconciled_pos_auth_src_fk";

-- RenameForeignKey
ALTER TABLE "reconciliation_conflicts" RENAME CONSTRAINT "reconciliation_conflicts_organizationId_selectedSourceSystemId_" TO "reconciliation_conflicts_organizationId_selectedSourceSyst_fkey";

-- RenameForeignKey
ALTER TABLE "source_ownership_rules" RENAME CONSTRAINT "source_ownership_rules_organizationId_relatedSourceSystemId_fke" TO "source_ownership_rules_organizationId_relatedSourceSystemI_fkey";

-- RenameForeignKey
ALTER TABLE "warehouse_transfer_lanes" RENAME CONSTRAINT "warehouse_transfer_lanes_org_dest_fkey" TO "warehouse_transfer_lanes_organizationId_destinationWarehou_fkey";

-- RenameForeignKey
ALTER TABLE "warehouse_transfer_lanes" RENAME CONSTRAINT "warehouse_transfer_lanes_org_source_fkey" TO "warehouse_transfer_lanes_organizationId_sourceWarehouseId_fkey";

-- RenameIndex
ALTER INDEX "excess_inventory_snapshots_organizationId_warehouseId_classific" RENAME TO "excess_inventory_snapshots_organizationId_warehouseId_class_idx";

-- RenameIndex
ALTER INDEX "forecast_accuracies_organizationId_skuId_scopeKey_methodCode_pe" RENAME TO "forecast_accuracies_organizationId_skuId_scopeKey_methodCod_key";

-- RenameIndex
ALTER INDEX "inventory_calculation_results_organizationId_calculationRunId_i" RENAME TO "inventory_calculation_results_organizationId_calculationRun_idx";

-- RenameIndex
ALTER INDEX "inventory_calculation_results_organizationId_skuId_warehouseId_" RENAME TO "inventory_calculation_results_organizationId_skuId_warehous_key";

-- RenameIndex
ALTER INDEX "inventory_reservations_organizationId_skuId_warehouseId_stat_id" RENAME TO "inventory_reservations_organizationId_skuId_warehouseId_sta_idx";

-- RenameIndex
ALTER INDEX "inventory_snapshot_items_organizationId_snapshotId_skuId_war_ke" RENAME TO "inventory_snapshot_items_organizationId_snapshotId_skuId_wa_key";

-- RenameIndex
ALTER INDEX "raw_import_records_organizationId_datasetType_externalSkuCode_i" RENAME TO "raw_import_records_organizationId_datasetType_externalSkuCo_idx";

-- RenameIndex
ALTER INDEX "raw_import_records_organizationId_datasetType_externalWarehouse" RENAME TO "raw_import_records_organizationId_datasetType_externalWareh_idx";

-- RenameIndex
ALTER INDEX "recommendations_organizationId_lifecycleStatus_priorityScore_id" RENAME TO "recommendations_organizationId_lifecycleStatus_priorityScor_idx";

-- RenameIndex
ALTER INDEX "reconciled_inventory_positions_organizationId_skuId_warehouseId" RENAME TO "reconciled_inventory_positions_organizationId_skuId_warehou_key";

-- RenameIndex
ALTER INDEX "source_ownership_rules_organizationId_sourceSystemId_datasetTyp" RENAME TO "source_ownership_rules_organizationId_sourceSystemId_datase_key";

-- RenameIndex
ALTER INDEX "stockout_risk_snapshots_organizationId_warehouseId_riskLabel_id" RENAME TO "stockout_risk_snapshots_organizationId_warehouseId_riskLabe_idx";

-- RenameIndex
ALTER INDEX "warehouse_aliases_organizationId_sourceScopeKey_externalCode_ke" RENAME TO "warehouse_aliases_organizationId_sourceScopeKey_externalCod_key";

-- RenameIndex
ALTER INDEX "warehouse_sku_configurations_organizationId_warehouseId_skuI_ke" RENAME TO "warehouse_sku_configurations_organizationId_warehouseId_sku_key";

-- RenameIndex
ALTER INDEX "warehouse_transfer_lanes_organizationId_sourceWarehouseId_desti" RENAME TO "warehouse_transfer_lanes_organizationId_sourceWarehouseId_d_key";

