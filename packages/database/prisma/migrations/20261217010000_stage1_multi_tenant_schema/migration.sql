-- CreateEnum
CREATE TYPE "OrgRole" AS ENUM ('OWNER', 'ADMIN', 'MANAGER', 'ANALYST', 'VIEWER');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "SourceSystemType" AS ENUM ('FILE_UPLOAD', 'SHOPIFY', 'AMAZON_IN', 'FLIPKART', 'UNICOMMERCE', 'EASYECOM', 'ZOHO_BOOKS', 'TALLY', 'CUSTOM_ERP');

-- CreateEnum
CREATE TYPE "DatasetType" AS ENUM ('SKUS', 'WAREHOUSES', 'SUPPLIERS', 'INVENTORY_SNAPSHOT', 'SALES_HISTORY', 'PURCHASE_ORDERS', 'GOODS_RECEIPTS');

-- CreateEnum
CREATE TYPE "ImportJobStatus" AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED');

-- CreateEnum
CREATE TYPE "DataQualitySeverity" AS ENUM ('ERROR', 'WARNING');

-- CreateEnum
CREATE TYPE "MovementType" AS ENUM ('RECEIPT', 'DISPATCH', 'ADJUSTMENT', 'TRANSFER_OUT', 'TRANSFER_IN', 'RETURN', 'DAMAGE', 'BLOCK', 'UNBLOCK');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('ACTIVE', 'FULFILLED', 'RELEASED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PoStatus" AS ENUM ('UNCONFIRMED', 'CONFIRMED', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TransferStatus" AS ENUM ('DRAFT', 'RECOMMENDED', 'APPROVED', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ConfidenceStatus" AS ENUM ('AVAILABLE', 'LOW_CONFIDENCE', 'INSUFFICIENT_HISTORY', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "RecommendationType" AS ENUM ('STOCKOUT_RISK', 'WAREHOUSE_NEED', 'INTER_WAREHOUSE_TRANSFER', 'PURCHASE_ORDER', 'EXCESS_INVENTORY', 'SLOW_MOVING', 'SUPPLIER_RISK');

-- CreateEnum
CREATE TYPE "PriorityBand" AS ENUM ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO');

-- CreateEnum
CREATE TYPE "RecommendationActionStatus" AS ENUM ('PROPOSED', 'REVIEWED', 'ACCEPTED', 'DISMISSED', 'EXPORTED');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'DISMISSED');

-- AlterTable
ALTER TABLE "organizations"
ADD COLUMN     "minHistoryDaysForForecast" INTEGER NOT NULL DEFAULT 14,
ADD COLUMN     "defaultSafetyStockDays" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN     "defaultReviewPeriodDays" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN     "excessCoverDaysThreshold" INTEGER NOT NULL DEFAULT 90,
ADD COLUMN     "slowMovingWindowDays" INTEGER NOT NULL DEFAULT 60;

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "tokenVersion" INTEGER NOT NULL DEFAULT 1,
    "lastLoginAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_members" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "OrgRole" NOT NULL DEFAULT 'VIEWER',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organization_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "OrgRole" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "invitedByMemberId" UUID,
    "acceptedByUserId" UUID,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "acceptedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_token_sessions" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "activeOrganizationId" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "revokedAt" TIMESTAMPTZ(6),
    "replacedBySessionId" UUID,
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_token_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "usedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_systems" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "SourceSystemType" NOT NULL DEFAULT 'FILE_UPLOAD',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "source_systems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_ownership_rules" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "sourceSystemId" UUID NOT NULL,
    "datasetType" "DatasetType" NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "source_ownership_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_mappings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "sourceSystemId" UUID,
    "name" TEXT NOT NULL,
    "datasetType" "DatasetType" NOT NULL,
    "columnMapJson" JSONB NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "import_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_jobs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "uploadedByUserId" UUID,
    "sourceSystemId" UUID,
    "importMappingId" UUID,
    "datasetType" "DatasetType" NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "fileHash" TEXT NOT NULL,
    "status" "ImportJobStatus" NOT NULL DEFAULT 'QUEUED',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "validRows" INTEGER NOT NULL DEFAULT 0,
    "errorRows" INTEGER NOT NULL DEFAULT 0,
    "warningRows" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMPTZ(6),
    "completedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_quality_issues" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "importJobId" UUID NOT NULL,
    "rowNumber" INTEGER,
    "field" TEXT,
    "severity" "DataQualitySeverity" NOT NULL DEFAULT 'ERROR',
    "errorCode" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "rawPayloadJson" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "data_quality_issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_categories" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentCategoryId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "productCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "brand" TEXT,
    "categoryId" UUID,
    "sourceRef" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skus" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "productId" UUID,
    "skuCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "uom" TEXT NOT NULL DEFAULT 'UNIT',
    "unitCost" DECIMAL(14,2),
    "sellingPrice" DECIMAL(14,2),
    "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "safetyStockDays" INTEGER,
    "reorderHorizonDays" INTEGER,
    "sourceRef" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "skus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sku_aliases" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "skuId" UUID NOT NULL,
    "sourceSystemId" UUID,
    "aliasCode" TEXT NOT NULL,
    "channel" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sku_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouses" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT,
    "state" TEXT,
    "countryCode" VARCHAR(2) NOT NULL DEFAULT 'IN',
    "isFulfillmentEnabled" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sourceRef" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouse_sku_configurations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "skuId" UUID NOT NULL,
    "safetyStockDays" INTEGER,
    "minReorderQty" INTEGER,
    "maxStockQty" INTEGER,
    "isStockingEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "warehouse_sku_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactEmail" TEXT,
    "defaultLeadTimeDays" INTEGER,
    "reliabilityScore" DECIMAL(5,2),
    "sourceRef" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_skus" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "skuId" UUID NOT NULL,
    "supplierSkuRef" TEXT,
    "unitCost" DECIMAL(14,2),
    "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "moqUnits" INTEGER,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "supplier_skus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_lead_times" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "supplierSkuId" UUID NOT NULL,
    "leadTimeDays" INTEGER NOT NULL,
    "effectiveFrom" TIMESTAMPTZ(6) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_lead_times_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_snapshots" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "warehouseId" UUID,
    "sourceSystemId" UUID,
    "importJobId" UUID,
    "snapshotAt" TIMESTAMPTZ(6) NOT NULL,
    "externalRef" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_snapshot_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "snapshotId" UUID NOT NULL,
    "skuId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "onHandQty" INTEGER,
    "reservedQty" INTEGER,
    "damagedQty" INTEGER,
    "blockedQty" INTEGER,
    "availableQty" INTEGER,
    "inTransitQty" INTEGER,
    "unitCost" DECIMAL(14,2),
    "sourceRef" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_snapshot_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_movements" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "skuId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "sourceSystemId" UUID,
    "movementType" "MovementType" NOT NULL,
    "quantityDelta" INTEGER NOT NULL,
    "occurredAt" TIMESTAMPTZ(6) NOT NULL,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "externalRef" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_reservations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "skuId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "salesOrderId" UUID,
    "quantity" INTEGER NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "reservedAt" TIMESTAMPTZ(6) NOT NULL,
    "expiresAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inventory_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_daily" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "skuId" UUID NOT NULL,
    "warehouseId" UUID,
    "channel" TEXT NOT NULL DEFAULT 'ALL',
    "salesDate" DATE NOT NULL,
    "unitsSold" INTEGER NOT NULL,
    "netRevenue" DECIMAL(14,2),
    "sourceRef" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sales_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_orders" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "warehouseId" UUID,
    "sourceSystemId" UUID,
    "importJobId" UUID,
    "orderNumber" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "orderDate" TIMESTAMPTZ(6) NOT NULL,
    "status" TEXT NOT NULL,
    "totalNetAmount" DECIMAL(14,2),
    "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "externalRef" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_order_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "salesOrderId" UUID NOT NULL,
    "skuId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(14,2),
    "netLineTotal" DECIMAL(14,2),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_returns" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "salesOrderId" UUID,
    "salesOrderItemId" UUID,
    "skuId" UUID NOT NULL,
    "warehouseId" UUID,
    "returnedQty" INTEGER NOT NULL,
    "isResellable" BOOLEAN NOT NULL DEFAULT false,
    "returnDate" TIMESTAMPTZ(6) NOT NULL,
    "reason" TEXT,
    "sourceRef" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_orders" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "poNumber" TEXT NOT NULL,
    "supplierId" UUID NOT NULL,
    "destinationWarehouseId" UUID NOT NULL,
    "sourceSystemId" UUID,
    "importJobId" UUID,
    "status" "PoStatus" NOT NULL DEFAULT 'UNCONFIRMED',
    "orderDate" TIMESTAMPTZ(6) NOT NULL,
    "expectedDeliveryDate" TIMESTAMPTZ(6),
    "confirmedAt" TIMESTAMPTZ(6),
    "externalRef" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "purchaseOrderId" UUID NOT NULL,
    "skuId" UUID NOT NULL,
    "orderedQty" INTEGER NOT NULL,
    "receivedQty" INTEGER NOT NULL DEFAULT 0,
    "cancelledQty" INTEGER NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(14,2),
    "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "purchase_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_receipts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "purchaseOrderId" UUID NOT NULL,
    "purchaseOrderItemId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "receiptNumber" TEXT NOT NULL,
    "acceptedQty" INTEGER NOT NULL,
    "damagedQty" INTEGER NOT NULL DEFAULT 0,
    "receivedAt" TIMESTAMPTZ(6) NOT NULL,
    "sourceRef" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_order_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfers" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "transferNumber" TEXT NOT NULL,
    "sourceWarehouseId" UUID NOT NULL,
    "destinationWarehouseId" UUID NOT NULL,
    "status" "TransferStatus" NOT NULL DEFAULT 'RECOMMENDED',
    "isAdvisoryOnly" BOOLEAN NOT NULL DEFAULT true,
    "requestedAt" TIMESTAMPTZ(6) NOT NULL,
    "expectedArrivalDate" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfer_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "stockTransferId" UUID NOT NULL,
    "skuId" UUID NOT NULL,
    "requestedQty" INTEGER NOT NULL,
    "shippedQty" INTEGER NOT NULL DEFAULT 0,
    "receivedQty" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stock_transfer_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "demand_forecasts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "skuId" UUID NOT NULL,
    "warehouseId" UUID,
    "forecastDate" DATE NOT NULL,
    "horizonDays" INTEGER NOT NULL,
    "expectedDailyQty" DECIMAL(14,4),
    "confidenceStatus" "ConfidenceStatus" NOT NULL,
    "historyDaysUsed" INTEGER NOT NULL,
    "methodCode" TEXT NOT NULL,
    "calculatedAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "demand_forecasts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "forecast_accuracies" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "skuId" UUID NOT NULL,
    "warehouseId" UUID,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "forecastedQty" DECIMAL(14,4) NOT NULL,
    "actualQty" DECIMAL(14,4) NOT NULL,
    "mape" DECIMAL(8,4),
    "bias" DECIMAL(14,4),
    "calculatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "forecast_accuracies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recommendations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "type" "RecommendationType" NOT NULL,
    "priorityScore" DECIMAL(8,2) NOT NULL,
    "priorityBand" "PriorityBand" NOT NULL,
    "confidenceStatus" "ConfidenceStatus" NOT NULL,
    "skuId" UUID,
    "warehouseId" UUID,
    "sourceWarehouseId" UUID,
    "supplierId" UUID,
    "purchaseOrderId" UUID,
    "recommendedQty" INTEGER,
    "financialImpactAmount" DECIMAL(14,2),
    "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "summary" TEXT NOT NULL,
    "calculatedAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recommendations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recommendation_evidences" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "recommendationId" UUID NOT NULL,
    "inputsJson" JSONB NOT NULL,
    "formulaOrRule" TEXT NOT NULL,
    "assumptionsJson" JSONB NOT NULL,
    "sourceRecordsJson" JSONB NOT NULL,
    "calculatedAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recommendation_evidences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recommendation_actions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "recommendationId" UUID NOT NULL,
    "actorUserId" UUID,
    "status" "RecommendationActionStatus" NOT NULL,
    "note" TEXT,
    "actedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recommendation_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_alerts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "alertType" TEXT NOT NULL,
    "severity" "PriorityBand" NOT NULL,
    "status" "AlertStatus" NOT NULL DEFAULT 'OPEN',
    "skuId" UUID,
    "warehouseId" UUID,
    "supplierId" UUID,
    "purchaseOrderId" UUID,
    "message" TEXT NOT NULL,
    "acknowledgedByUserId" UUID,
    "acknowledgedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inventory_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "organizationId" UUID,
    "actorUserId" UUID,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "metadataJson" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE INDEX "organization_members_userId_isActive_idx" ON "organization_members"("userId", "isActive");
CREATE UNIQUE INDEX "organization_members_organizationId_userId_key" ON "organization_members"("organizationId", "userId");
CREATE UNIQUE INDEX "organization_members_organizationId_id_key" ON "organization_members"("organizationId", "id");
CREATE UNIQUE INDEX "invitations_tokenHash_key" ON "invitations"("tokenHash");
CREATE INDEX "invitations_organizationId_email_status_idx" ON "invitations"("organizationId", "email", "status");
CREATE UNIQUE INDEX "invitations_organizationId_id_key" ON "invitations"("organizationId", "id");
CREATE UNIQUE INDEX "refresh_token_sessions_tokenHash_key" ON "refresh_token_sessions"("tokenHash");
CREATE INDEX "refresh_token_sessions_userId_familyId_idx" ON "refresh_token_sessions"("userId", "familyId");
CREATE INDEX "refresh_token_sessions_expiresAt_idx" ON "refresh_token_sessions"("expiresAt");
CREATE UNIQUE INDEX "password_reset_tokens_tokenHash_key" ON "password_reset_tokens"("tokenHash");
CREATE INDEX "password_reset_tokens_userId_expiresAt_idx" ON "password_reset_tokens"("userId", "expiresAt");
CREATE UNIQUE INDEX "source_systems_organizationId_code_key" ON "source_systems"("organizationId", "code");
CREATE UNIQUE INDEX "source_systems_organizationId_id_key" ON "source_systems"("organizationId", "id");
CREATE UNIQUE INDEX "source_ownership_rules_organizationId_sourceSystemId_dataset_key" ON "source_ownership_rules"("organizationId", "sourceSystemId", "datasetType");
CREATE UNIQUE INDEX "source_ownership_rules_organizationId_id_key" ON "source_ownership_rules"("organizationId", "id");
CREATE UNIQUE INDEX "import_mappings_organizationId_datasetType_name_key" ON "import_mappings"("organizationId", "datasetType", "name");
CREATE UNIQUE INDEX "import_mappings_organizationId_id_key" ON "import_mappings"("organizationId", "id");
CREATE INDEX "import_jobs_organizationId_datasetType_createdAt_idx" ON "import_jobs"("organizationId", "datasetType", "createdAt");
CREATE INDEX "import_jobs_organizationId_status_idx" ON "import_jobs"("organizationId", "status");
CREATE UNIQUE INDEX "import_jobs_organizationId_id_key" ON "import_jobs"("organizationId", "id");
CREATE INDEX "data_quality_issues_organizationId_importJobId_severity_idx" ON "data_quality_issues"("organizationId", "importJobId", "severity");
CREATE UNIQUE INDEX "data_quality_issues_organizationId_id_key" ON "data_quality_issues"("organizationId", "id");
CREATE UNIQUE INDEX "product_categories_organizationId_code_key" ON "product_categories"("organizationId", "code");
CREATE UNIQUE INDEX "product_categories_organizationId_id_key" ON "product_categories"("organizationId", "id");
CREATE INDEX "products_organizationId_categoryId_idx" ON "products"("organizationId", "categoryId");
CREATE UNIQUE INDEX "products_organizationId_productCode_key" ON "products"("organizationId", "productCode");
CREATE UNIQUE INDEX "products_organizationId_id_key" ON "products"("organizationId", "id");
CREATE INDEX "skus_organizationId_productId_idx" ON "skus"("organizationId", "productId");
CREATE UNIQUE INDEX "skus_organizationId_skuCode_key" ON "skus"("organizationId", "skuCode");
CREATE UNIQUE INDEX "skus_organizationId_id_key" ON "skus"("organizationId", "id");
CREATE INDEX "sku_aliases_organizationId_skuId_idx" ON "sku_aliases"("organizationId", "skuId");
CREATE UNIQUE INDEX "sku_aliases_organizationId_aliasCode_key" ON "sku_aliases"("organizationId", "aliasCode");
CREATE UNIQUE INDEX "sku_aliases_organizationId_id_key" ON "sku_aliases"("organizationId", "id");
CREATE UNIQUE INDEX "warehouses_organizationId_code_key" ON "warehouses"("organizationId", "code");
CREATE UNIQUE INDEX "warehouses_organizationId_id_key" ON "warehouses"("organizationId", "id");
CREATE INDEX "warehouse_sku_configurations_organizationId_skuId_idx" ON "warehouse_sku_configurations"("organizationId", "skuId");
CREATE UNIQUE INDEX "warehouse_sku_configurations_organizationId_warehouseId_skuI_key" ON "warehouse_sku_configurations"("organizationId", "warehouseId", "skuId");
CREATE UNIQUE INDEX "warehouse_sku_configurations_organizationId_id_key" ON "warehouse_sku_configurations"("organizationId", "id");
CREATE UNIQUE INDEX "suppliers_organizationId_code_key" ON "suppliers"("organizationId", "code");
CREATE UNIQUE INDEX "suppliers_organizationId_id_key" ON "suppliers"("organizationId", "id");
CREATE INDEX "supplier_skus_organizationId_skuId_idx" ON "supplier_skus"("organizationId", "skuId");
CREATE UNIQUE INDEX "supplier_skus_organizationId_supplierId_skuId_key" ON "supplier_skus"("organizationId", "supplierId", "skuId");
CREATE UNIQUE INDEX "supplier_skus_organizationId_id_key" ON "supplier_skus"("organizationId", "id");
CREATE INDEX "supplier_lead_times_organizationId_supplierSkuId_effectiveF_idx" ON "supplier_lead_times"("organizationId", "supplierSkuId", "effectiveFrom");
CREATE UNIQUE INDEX "supplier_lead_times_organizationId_id_key" ON "supplier_lead_times"("organizationId", "id");
CREATE INDEX "inventory_snapshots_organizationId_warehouseId_snapshotAt_idx" ON "inventory_snapshots"("organizationId", "warehouseId", "snapshotAt");
CREATE INDEX "inventory_snapshots_organizationId_snapshotAt_idx" ON "inventory_snapshots"("organizationId", "snapshotAt");
CREATE UNIQUE INDEX "inventory_snapshots_organizationId_id_key" ON "inventory_snapshots"("organizationId", "id");
CREATE INDEX "inventory_snapshot_items_organizationId_skuId_warehouseId_idx" ON "inventory_snapshot_items"("organizationId", "skuId", "warehouseId");
CREATE UNIQUE INDEX "inventory_snapshot_items_organizationId_snapshotId_skuId_war_key" ON "inventory_snapshot_items"("organizationId", "snapshotId", "skuId", "warehouseId");
CREATE UNIQUE INDEX "inventory_snapshot_items_organizationId_id_key" ON "inventory_snapshot_items"("organizationId", "id");
CREATE INDEX "inventory_movements_organizationId_skuId_warehouseId_occurr_idx" ON "inventory_movements"("organizationId", "skuId", "warehouseId", "occurredAt");
CREATE UNIQUE INDEX "inventory_movements_organizationId_id_key" ON "inventory_movements"("organizationId", "id");
CREATE INDEX "inventory_reservations_organizationId_skuId_warehouseId_stat_idx" ON "inventory_reservations"("organizationId", "skuId", "warehouseId", "status");
CREATE UNIQUE INDEX "inventory_reservations_organizationId_id_key" ON "inventory_reservations"("organizationId", "id");
CREATE INDEX "sales_daily_organizationId_skuId_salesDate_idx" ON "sales_daily"("organizationId", "skuId", "salesDate");
CREATE INDEX "sales_daily_organizationId_warehouseId_salesDate_idx" ON "sales_daily"("organizationId", "warehouseId", "salesDate");
CREATE UNIQUE INDEX "sales_daily_organizationId_id_key" ON "sales_daily"("organizationId", "id");
CREATE INDEX "sales_orders_organizationId_orderDate_idx" ON "sales_orders"("organizationId", "orderDate");
CREATE UNIQUE INDEX "sales_orders_organizationId_orderNumber_key" ON "sales_orders"("organizationId", "orderNumber");
CREATE UNIQUE INDEX "sales_orders_organizationId_id_key" ON "sales_orders"("organizationId", "id");
CREATE INDEX "sales_order_items_organizationId_skuId_idx" ON "sales_order_items"("organizationId", "skuId");
CREATE UNIQUE INDEX "sales_order_items_organizationId_salesOrderId_skuId_key" ON "sales_order_items"("organizationId", "salesOrderId", "skuId");
CREATE UNIQUE INDEX "sales_order_items_organizationId_id_key" ON "sales_order_items"("organizationId", "id");
CREATE INDEX "sales_returns_organizationId_skuId_returnDate_idx" ON "sales_returns"("organizationId", "skuId", "returnDate");
CREATE UNIQUE INDEX "sales_returns_organizationId_id_key" ON "sales_returns"("organizationId", "id");
CREATE INDEX "purchase_orders_organizationId_status_expectedDeliveryDate_idx" ON "purchase_orders"("organizationId", "status", "expectedDeliveryDate");
CREATE INDEX "purchase_orders_organizationId_destinationWarehouseId_idx" ON "purchase_orders"("organizationId", "destinationWarehouseId");
CREATE UNIQUE INDEX "purchase_orders_organizationId_poNumber_key" ON "purchase_orders"("organizationId", "poNumber");
CREATE UNIQUE INDEX "purchase_orders_organizationId_id_key" ON "purchase_orders"("organizationId", "id");
CREATE INDEX "purchase_order_items_organizationId_skuId_idx" ON "purchase_order_items"("organizationId", "skuId");
CREATE UNIQUE INDEX "purchase_order_items_organizationId_purchaseOrderId_skuId_key" ON "purchase_order_items"("organizationId", "purchaseOrderId", "skuId");
CREATE UNIQUE INDEX "purchase_order_items_organizationId_id_key" ON "purchase_order_items"("organizationId", "id");
CREATE INDEX "purchase_order_receipts_organizationId_purchaseOrderId_rece_idx" ON "purchase_order_receipts"("organizationId", "purchaseOrderId", "receivedAt");
CREATE UNIQUE INDEX "purchase_order_receipts_organizationId_receiptNumber_purcha_key" ON "purchase_order_receipts"("organizationId", "receiptNumber", "purchaseOrderItemId");
CREATE UNIQUE INDEX "purchase_order_receipts_organizationId_id_key" ON "purchase_order_receipts"("organizationId", "id");
CREATE INDEX "stock_transfers_organizationId_status_idx" ON "stock_transfers"("organizationId", "status");
CREATE UNIQUE INDEX "stock_transfers_organizationId_transferNumber_key" ON "stock_transfers"("organizationId", "transferNumber");
CREATE UNIQUE INDEX "stock_transfers_organizationId_id_key" ON "stock_transfers"("organizationId", "id");
CREATE INDEX "stock_transfer_items_organizationId_skuId_idx" ON "stock_transfer_items"("organizationId", "skuId");
CREATE UNIQUE INDEX "stock_transfer_items_organizationId_stockTransferId_skuId_key" ON "stock_transfer_items"("organizationId", "stockTransferId", "skuId");
CREATE UNIQUE INDEX "stock_transfer_items_organizationId_id_key" ON "stock_transfer_items"("organizationId", "id");
CREATE INDEX "demand_forecasts_organizationId_skuId_warehouseId_forecastD_idx" ON "demand_forecasts"("organizationId", "skuId", "warehouseId", "forecastDate");
CREATE UNIQUE INDEX "demand_forecasts_organizationId_id_key" ON "demand_forecasts"("organizationId", "id");
CREATE INDEX "forecast_accuracies_organizationId_skuId_periodEnd_idx" ON "forecast_accuracies"("organizationId", "skuId", "periodEnd");
CREATE UNIQUE INDEX "forecast_accuracies_organizationId_id_key" ON "forecast_accuracies"("organizationId", "id");
CREATE INDEX "recommendations_organizationId_priorityBand_calculatedAt_idx" ON "recommendations"("organizationId", "priorityBand", "calculatedAt");
CREATE INDEX "recommendations_organizationId_type_skuId_idx" ON "recommendations"("organizationId", "type", "skuId");
CREATE UNIQUE INDEX "recommendations_organizationId_id_key" ON "recommendations"("organizationId", "id");
CREATE INDEX "recommendation_evidences_organizationId_recommendationId_idx" ON "recommendation_evidences"("organizationId", "recommendationId");
CREATE UNIQUE INDEX "recommendation_evidences_organizationId_id_key" ON "recommendation_evidences"("organizationId", "id");
CREATE INDEX "recommendation_actions_organizationId_recommendationId_acte_idx" ON "recommendation_actions"("organizationId", "recommendationId", "actedAt");
CREATE UNIQUE INDEX "recommendation_actions_organizationId_id_key" ON "recommendation_actions"("organizationId", "id");
CREATE INDEX "inventory_alerts_organizationId_status_severity_idx" ON "inventory_alerts"("organizationId", "status", "severity");
CREATE UNIQUE INDEX "inventory_alerts_organizationId_id_key" ON "inventory_alerts"("organizationId", "id");
CREATE INDEX "audit_logs_organizationId_createdAt_idx" ON "audit_logs"("organizationId", "createdAt");
CREATE INDEX "audit_logs_actorUserId_createdAt_idx" ON "audit_logs"("actorUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_organizationId_invitedByMemberId_fkey" FOREIGN KEY ("organizationId", "invitedByMemberId") REFERENCES "organization_members"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_acceptedByUserId_fkey" FOREIGN KEY ("acceptedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "refresh_token_sessions" ADD CONSTRAINT "refresh_token_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "refresh_token_sessions" ADD CONSTRAINT "refresh_token_sessions_activeOrganizationId_fkey" FOREIGN KEY ("activeOrganizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "source_systems" ADD CONSTRAINT "source_systems_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "source_ownership_rules" ADD CONSTRAINT "source_ownership_rules_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "source_ownership_rules" ADD CONSTRAINT "source_ownership_rules_organizationId_sourceSystemId_fkey" FOREIGN KEY ("organizationId", "sourceSystemId") REFERENCES "source_systems"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "import_mappings" ADD CONSTRAINT "import_mappings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "import_mappings" ADD CONSTRAINT "import_mappings_organizationId_sourceSystemId_fkey" FOREIGN KEY ("organizationId", "sourceSystemId") REFERENCES "source_systems"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_organizationId_sourceSystemId_fkey" FOREIGN KEY ("organizationId", "sourceSystemId") REFERENCES "source_systems"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_organizationId_importMappingId_fkey" FOREIGN KEY ("organizationId", "importMappingId") REFERENCES "import_mappings"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "data_quality_issues" ADD CONSTRAINT "data_quality_issues_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "data_quality_issues" ADD CONSTRAINT "data_quality_issues_organizationId_importJobId_fkey" FOREIGN KEY ("organizationId", "importJobId") REFERENCES "import_jobs"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_organizationId_parentCategoryId_fkey" FOREIGN KEY ("organizationId", "parentCategoryId") REFERENCES "product_categories"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "products" ADD CONSTRAINT "products_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "products" ADD CONSTRAINT "products_organizationId_categoryId_fkey" FOREIGN KEY ("organizationId", "categoryId") REFERENCES "product_categories"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "skus" ADD CONSTRAINT "skus_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "skus" ADD CONSTRAINT "skus_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "sku_aliases" ADD CONSTRAINT "sku_aliases_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sku_aliases" ADD CONSTRAINT "sku_aliases_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sku_aliases" ADD CONSTRAINT "sku_aliases_organizationId_sourceSystemId_fkey" FOREIGN KEY ("organizationId", "sourceSystemId") REFERENCES "source_systems"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "warehouse_sku_configurations" ADD CONSTRAINT "warehouse_sku_configurations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "warehouse_sku_configurations" ADD CONSTRAINT "warehouse_sku_configurations_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "warehouse_sku_configurations" ADD CONSTRAINT "warehouse_sku_configurations_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "supplier_skus" ADD CONSTRAINT "supplier_skus_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "supplier_skus" ADD CONSTRAINT "supplier_skus_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "supplier_skus" ADD CONSTRAINT "supplier_skus_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "supplier_lead_times" ADD CONSTRAINT "supplier_lead_times_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "supplier_lead_times" ADD CONSTRAINT "supplier_lead_times_organizationId_supplierSkuId_fkey" FOREIGN KEY ("organizationId", "supplierSkuId") REFERENCES "supplier_skus"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_snapshots" ADD CONSTRAINT "inventory_snapshots_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_snapshots" ADD CONSTRAINT "inventory_snapshots_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "inventory_snapshots" ADD CONSTRAINT "inventory_snapshots_organizationId_sourceSystemId_fkey" FOREIGN KEY ("organizationId", "sourceSystemId") REFERENCES "source_systems"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "inventory_snapshots" ADD CONSTRAINT "inventory_snapshots_organizationId_importJobId_fkey" FOREIGN KEY ("organizationId", "importJobId") REFERENCES "import_jobs"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "inventory_snapshot_items" ADD CONSTRAINT "inventory_snapshot_items_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_snapshot_items" ADD CONSTRAINT "inventory_snapshot_items_organizationId_snapshotId_fkey" FOREIGN KEY ("organizationId", "snapshotId") REFERENCES "inventory_snapshots"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_snapshot_items" ADD CONSTRAINT "inventory_snapshot_items_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_snapshot_items" ADD CONSTRAINT "inventory_snapshot_items_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_organizationId_sourceSystemId_fkey" FOREIGN KEY ("organizationId", "sourceSystemId") REFERENCES "source_systems"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inventory_reservations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inventory_reservations_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inventory_reservations_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inventory_reservations_organizationId_salesOrderId_fkey" FOREIGN KEY ("organizationId", "salesOrderId") REFERENCES "sales_orders"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "sales_daily" ADD CONSTRAINT "sales_daily_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sales_daily" ADD CONSTRAINT "sales_daily_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sales_daily" ADD CONSTRAINT "sales_daily_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_organizationId_sourceSystemId_fkey" FOREIGN KEY ("organizationId", "sourceSystemId") REFERENCES "source_systems"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_organizationId_importJobId_fkey" FOREIGN KEY ("organizationId", "importJobId") REFERENCES "import_jobs"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_organizationId_salesOrderId_fkey" FOREIGN KEY ("organizationId", "salesOrderId") REFERENCES "sales_orders"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_organizationId_salesOrderId_fkey" FOREIGN KEY ("organizationId", "salesOrderId") REFERENCES "sales_orders"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_organizationId_salesOrderItemId_fkey" FOREIGN KEY ("organizationId", "salesOrderItemId") REFERENCES "sales_order_items"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_organizationId_destinationWarehouseId_fkey" FOREIGN KEY ("organizationId", "destinationWarehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_organizationId_sourceSystemId_fkey" FOREIGN KEY ("organizationId", "sourceSystemId") REFERENCES "source_systems"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_organizationId_importJobId_fkey" FOREIGN KEY ("organizationId", "importJobId") REFERENCES "import_jobs"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_organizationId_purchaseOrderId_fkey" FOREIGN KEY ("organizationId", "purchaseOrderId") REFERENCES "purchase_orders"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_order_receipts" ADD CONSTRAINT "purchase_order_receipts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "purchase_order_receipts" ADD CONSTRAINT "purchase_order_receipts_organizationId_purchaseOrderId_fkey" FOREIGN KEY ("organizationId", "purchaseOrderId") REFERENCES "purchase_orders"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "purchase_order_receipts" ADD CONSTRAINT "purchase_order_receipts_organizationId_purchaseOrderItemId_fkey" FOREIGN KEY ("organizationId", "purchaseOrderItemId") REFERENCES "purchase_order_items"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "purchase_order_receipts" ADD CONSTRAINT "purchase_order_receipts_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_organizationId_sourceWarehouseId_fkey" FOREIGN KEY ("organizationId", "sourceWarehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_organizationId_destinationWarehouseId_fkey" FOREIGN KEY ("organizationId", "destinationWarehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_organizationId_stockTransferId_fkey" FOREIGN KEY ("organizationId", "stockTransferId") REFERENCES "stock_transfers"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "demand_forecasts" ADD CONSTRAINT "demand_forecasts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "demand_forecasts" ADD CONSTRAINT "demand_forecasts_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "demand_forecasts" ADD CONSTRAINT "demand_forecasts_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "forecast_accuracies" ADD CONSTRAINT "forecast_accuracies_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "forecast_accuracies" ADD CONSTRAINT "forecast_accuracies_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "forecast_accuracies" ADD CONSTRAINT "forecast_accuracies_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_organizationId_sourceWarehouseId_fkey" FOREIGN KEY ("organizationId", "sourceWarehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_organizationId_purchaseOrderId_fkey" FOREIGN KEY ("organizationId", "purchaseOrderId") REFERENCES "purchase_orders"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "recommendation_evidences" ADD CONSTRAINT "recommendation_evidences_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "recommendation_evidences" ADD CONSTRAINT "recommendation_evidences_organizationId_recommendationId_fkey" FOREIGN KEY ("organizationId", "recommendationId") REFERENCES "recommendations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "recommendation_actions" ADD CONSTRAINT "recommendation_actions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "recommendation_actions" ADD CONSTRAINT "recommendation_actions_organizationId_recommendationId_fkey" FOREIGN KEY ("organizationId", "recommendationId") REFERENCES "recommendations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "recommendation_actions" ADD CONSTRAINT "recommendation_actions_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "inventory_alerts" ADD CONSTRAINT "inventory_alerts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_alerts" ADD CONSTRAINT "inventory_alerts_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "inventory_alerts" ADD CONSTRAINT "inventory_alerts_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "inventory_alerts" ADD CONSTRAINT "inventory_alerts_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "inventory_alerts" ADD CONSTRAINT "inventory_alerts_organizationId_purchaseOrderId_fkey" FOREIGN KEY ("organizationId", "purchaseOrderId") REFERENCES "purchase_orders"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "inventory_alerts" ADD CONSTRAINT "inventory_alerts_acknowledgedByUserId_fkey" FOREIGN KEY ("acknowledgedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
