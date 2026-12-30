-- Stage 9: Warehouse Intelligence, Transfer Lanes, Advisory Transfer Recommendations & Lifecycle Tracking

ALTER TYPE "TransferStatus" ADD VALUE IF NOT EXISTS 'PARTIALLY_RECEIVED';
ALTER TYPE "TransferStatus" ADD VALUE IF NOT EXISTS 'DISCREPANCY';
ALTER TYPE "TransferStatus" ADD VALUE IF NOT EXISTS 'REJECTED';

ALTER TABLE "warehouse_sku_configurations"
  ADD COLUMN "isTransferOutAllowed" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "minTransferReserveUnits" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "transferPackSize" INTEGER,
  ADD COLUMN "minTransferQty" INTEGER;

CREATE TABLE "warehouse_transfer_lanes" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "sourceWarehouseId" UUID NOT NULL,
  "destinationWarehouseId" UUID NOT NULL,
  "transitDays" INTEGER,
  "transferCostPerUnit" DECIMAL(14,2),
  "fixedTransferCost" DECIMAL(14,2),
  "packSize" INTEGER,
  "minTransferQty" INTEGER,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "warehouse_transfer_lanes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "warehouse_transfer_lanes_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "warehouse_transfer_lanes_org_source_fkey"
    FOREIGN KEY ("organizationId", "sourceWarehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "warehouse_transfer_lanes_org_dest_fkey"
    FOREIGN KEY ("organizationId", "destinationWarehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "warehouse_transfer_lanes_organizationId_sourceWarehouseId_destinationWarehouseId_key"
  ON "warehouse_transfer_lanes"("organizationId", "sourceWarehouseId", "destinationWarehouseId");
CREATE UNIQUE INDEX "warehouse_transfer_lanes_organizationId_id_key"
  ON "warehouse_transfer_lanes"("organizationId", "id");
CREATE INDEX "warehouse_transfer_lanes_organizationId_isActive_idx"
  ON "warehouse_transfer_lanes"("organizationId", "isActive");

ALTER TABLE "stock_transfers"
  ADD COLUMN "sourceRecommendationId" UUID,
  ADD COLUMN "assignedToUserId" UUID,
  ADD COLUMN "approvedByUserId" UUID,
  ADD COLUMN "approvedAt" TIMESTAMPTZ(6),
  ADD COLUMN "dispatchedByUserId" UUID,
  ADD COLUMN "dispatchedAt" TIMESTAMPTZ(6),
  ADD COLUMN "receivedByUserId" UUID,
  ADD COLUMN "receivedAt" TIMESTAMPTZ(6),
  ADD COLUMN "estimatedTransitDays" INTEGER,
  ADD COLUMN "estimatedTransferCost" DECIMAL(14,2),
  ADD COLUMN "notes" TEXT,
  ADD COLUMN "discrepancyNotes" TEXT,
  ADD CONSTRAINT "stock_transfers_assignedToUserId_fkey"
    FOREIGN KEY ("assignedToUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "stock_transfers_approvedByUserId_fkey"
    FOREIGN KEY ("approvedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "stock_transfers_dispatchedByUserId_fkey"
    FOREIGN KEY ("dispatchedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "stock_transfers_receivedByUserId_fkey"
    FOREIGN KEY ("receivedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "stock_transfer_items"
  ADD COLUMN "recommendedQty" INTEGER,
  ADD COLUMN "damagedQty" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "discrepancyQty" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "discrepancyReason" TEXT,
  ADD COLUMN "unitCostBasis" DECIMAL(14,2);

ALTER TABLE "recommendations"
  ADD COLUMN "workflowStatus" TEXT NOT NULL DEFAULT 'PROPOSED',
  ADD COLUMN "editedQty" INTEGER,
  ADD COLUMN "assignedToUserId" UUID,
  ADD COLUMN "stockTransferId" UUID,
  ADD COLUMN "metadataJson" JSONB,
  ADD COLUMN "isLatest" BOOLEAN NOT NULL DEFAULT true,
  ADD CONSTRAINT "recommendations_assignedToUserId_fkey"
    FOREIGN KEY ("assignedToUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "recommendations_org_transfer_fkey"
    FOREIGN KEY ("organizationId", "stockTransferId") REFERENCES "stock_transfers"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE INDEX "recommendations_organizationId_type_isLatest_workflowStatus_idx"
  ON "recommendations"("organizationId", "type", "isLatest", "workflowStatus");
