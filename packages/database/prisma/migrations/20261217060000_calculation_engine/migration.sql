-- Stage 7: Central Deterministic Inventory Calculation Engine Persistence

CREATE TYPE "CalculationResultStatus" AS ENUM ('COMPUTED', 'LOW_CONFIDENCE', 'INSUFFICIENT_HISTORY', 'ZERO_DEMAND', 'UNAVAILABLE', 'STALE');

CREATE TABLE "calculation_runs" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "triggeredByUserId" UUID,
  "triggerType" TEXT NOT NULL DEFAULT 'MANUAL',
  "status" TEXT NOT NULL DEFAULT 'COMPLETED',
  "asOfDate" TIMESTAMPTZ(6) NOT NULL,
  "formulaVersion" TEXT NOT NULL,
  "totalPositionsEvaluated" INTEGER NOT NULL DEFAULT 0,
  "computedCount" INTEGER NOT NULL DEFAULT 0,
  "warningCount" INTEGER NOT NULL DEFAULT 0,
  "unavailableCount" INTEGER NOT NULL DEFAULT 0,
  "errorMessage" TEXT,
  "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "calculation_runs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "calculation_runs_organizationId_id_key" ON "calculation_runs"("organizationId", "id");
CREATE INDEX "calculation_runs_organizationId_createdAt_idx" ON "calculation_runs"("organizationId", "createdAt");

ALTER TABLE "calculation_runs"
  ADD CONSTRAINT "calculation_runs_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calculation_runs"
  ADD CONSTRAINT "calculation_runs_triggeredByUserId_fkey"
  FOREIGN KEY ("triggeredByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "inventory_calculation_results" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "calculationRunId" UUID NOT NULL,
  "skuId" UUID NOT NULL,
  "warehouseId" UUID NOT NULL,
  "onHandQty" INTEGER,
  "reservedQty" INTEGER,
  "damagedQty" INTEGER,
  "blockedQty" INTEGER,
  "availableQty" INTEGER,
  "inTransitQty" INTEGER,
  "eligibleInboundQty" INTEGER NOT NULL DEFAULT 0,
  "unconfirmedPoQty" INTEGER NOT NULL DEFAULT 0,
  "historicalDailyDemand" DECIMAL(14,4),
  "forecastDailyDemand" DECIMAL(14,4),
  "safetyStockQty" DECIMAL(14,4),
  "safetyStockMethod" TEXT NOT NULL DEFAULT 'DAYS_OF_COVER',
  "stockCoverDays" DECIMAL(14,4),
  "leadTimeDemandQty" DECIMAL(14,4),
  "reorderPointQty" DECIMAL(14,4),
  "targetStockQty" DECIMAL(14,4),
  "netPurchaseRequirementQty" DECIMAL(14,4),
  "recommendedOrderQty" INTEGER,
  "stockoutDate" DATE,
  "daysUntilStockout" INTEGER,
  "hasPartialStockout" BOOLEAN NOT NULL DEFAULT false,
  "excessUnits" DECIMAL(14,4),
  "excessValueAmount" DECIMAL(14,2),
  "unitCost" DECIMAL(14,2),
  "costBasis" TEXT,
  "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'INR',
  "effectiveLeadTimeDays" INTEGER,
  "status" "CalculationResultStatus" NOT NULL,
  "traceJson" JSONB NOT NULL,
  "calculatedAt" TIMESTAMPTZ(6) NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_calculation_results_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "inventory_calculation_results_organizationId_skuId_warehouseId_key" ON "inventory_calculation_results"("organizationId", "skuId", "warehouseId");
CREATE UNIQUE INDEX "inventory_calculation_results_organizationId_id_key" ON "inventory_calculation_results"("organizationId", "id");
CREATE INDEX "inventory_calculation_results_organizationId_status_idx" ON "inventory_calculation_results"("organizationId", "status");
CREATE INDEX "inventory_calculation_results_organizationId_calculationRunId_idx" ON "inventory_calculation_results"("organizationId", "calculationRunId");

ALTER TABLE "inventory_calculation_results"
  ADD CONSTRAINT "inventory_calculation_results_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_calculation_results"
  ADD CONSTRAINT "inventory_calculation_results_organizationId_calculationRunId_fkey"
  FOREIGN KEY ("organizationId", "calculationRunId") REFERENCES "calculation_runs"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_calculation_results"
  ADD CONSTRAINT "inventory_calculation_results_organizationId_skuId_fkey"
  FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_calculation_results"
  ADD CONSTRAINT "inventory_calculation_results_organizationId_warehouseId_fkey"
  FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
