-- Stage 10 & 11: Purchase Planning, Supplier MOV, PO Lifecycle & Excess/Slow-Moving Inventory Intelligence

CREATE TYPE "ExcessClassification" AS ENUM ('HEALTHY', 'EXCESS', 'SLOW_MOVING', 'NON_MOVING', 'MISSING_SALES_HISTORY');

ALTER TABLE "suppliers"
  ADD COLUMN "minOrderValue" DECIMAL(14,2);

ALTER TABLE "supplier_skus"
  ADD COLUMN "minOrderValue" DECIMAL(14,2);

ALTER TABLE "purchase_orders"
  ADD COLUMN "isAdvisoryOnly" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "workflowStage" TEXT NOT NULL DEFAULT 'IMPORTED',
  ADD COLUMN "sourceRecommendationId" UUID,
  ADD COLUMN "assignedToUserId" UUID,
  ADD COLUMN "markedRaisedByUserId" UUID,
  ADD COLUMN "markedRaisedAt" TIMESTAMPTZ(6),
  ADD COLUMN "dispatchedAt" TIMESTAMPTZ(6),
  ADD COLUMN "notes" TEXT,
  ADD CONSTRAINT "purchase_orders_assignedToUserId_fkey"
    FOREIGN KEY ("assignedToUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "purchase_orders_markedRaisedByUserId_fkey"
    FOREIGN KEY ("markedRaisedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "purchase_order_items"
  ADD COLUMN "recommendedQty" INTEGER,
  ADD COLUMN "adjustmentNotes" TEXT;

ALTER TABLE "purchase_order_receipts"
  ADD COLUMN "receivedByUserId" UUID,
  ADD COLUMN "notes" TEXT,
  ADD CONSTRAINT "purchase_order_receipts_receivedByUserId_fkey"
    FOREIGN KEY ("receivedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "excess_inventory_snapshots" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "skuId" UUID NOT NULL,
  "warehouseId" UUID NOT NULL,
  "classification" "ExcessClassification" NOT NULL,
  "isExcess" BOOLEAN NOT NULL DEFAULT false,
  "isSlowMoving" BOOLEAN NOT NULL DEFAULT false,
  "isNonMoving" BOOLEAN NOT NULL DEFAULT false,
  "isHighCover" BOOLEAN NOT NULL DEFAULT false,
  "isDecliningDemand" BOOLEAN NOT NULL DEFAULT false,
  "hasNoRecentSales" BOOLEAN NOT NULL DEFAULT false,
  "availableQty" INTEGER,
  "onHandQty" INTEGER,
  "targetStockQty" DECIMAL(14,4),
  "excessUnits" DECIMAL(14,4),
  "stockCoverDays" DECIMAL(14,4),
  "unitCost" DECIMAL(14,2),
  "costBasis" TEXT,
  "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'INR',
  "excessValueAmount" DECIMAL(14,2),
  "availableInventoryValue" DECIMAL(14,2),
  "onHandInventoryValue" DECIMAL(14,2),
  "recentDailyDemand" DECIMAL(14,4),
  "priorDailyDemand" DECIMAL(14,4),
  "demandTrendPct" DECIMAL(8,2),
  "lastSaleDate" DATE,
  "daysSinceLastSale" INTEGER,
  "lastReceiptDate" DATE,
  "inventoryAgeDays" INTEGER,
  "ageBasis" TEXT,
  "ageBucket" TEXT NOT NULL DEFAULT 'UNKNOWN',
  "latestInventoryAt" TIMESTAMPTZ(6),
  "latestSalesDate" DATE,
  "suggestedActionsJson" JSONB NOT NULL,
  "warningsJson" JSONB NOT NULL,
  "traceJson" JSONB NOT NULL,
  "calculatedAt" TIMESTAMPTZ(6) NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "excess_inventory_snapshots_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "excess_inventory_snapshots_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "excess_inventory_snapshots_org_sku_fkey"
    FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "excess_inventory_snapshots_org_wh_fkey"
    FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "excess_inventory_snapshots_organizationId_skuId_warehouseId_key"
  ON "excess_inventory_snapshots"("organizationId", "skuId", "warehouseId");
CREATE UNIQUE INDEX "excess_inventory_snapshots_organizationId_id_key"
  ON "excess_inventory_snapshots"("organizationId", "id");
CREATE INDEX "excess_inventory_snapshots_organizationId_classification_idx"
  ON "excess_inventory_snapshots"("organizationId", "classification");
CREATE INDEX "excess_inventory_snapshots_organizationId_warehouseId_classification_idx"
  ON "excess_inventory_snapshots"("organizationId", "warehouseId", "classification");
