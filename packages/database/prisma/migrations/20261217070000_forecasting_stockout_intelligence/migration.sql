-- Stage 8: Demand Forecasting, WAPE Accuracy, Stockout Prediction & Risk Thresholds

CREATE TYPE "StockoutRiskLabel" AS ENUM ('CRITICAL', 'HIGH', 'MEDIUM', 'HEALTHY', 'UNAVAILABLE');
CREATE TYPE "ForecastAccuracyStatus" AS ENUM ('COMPUTED', 'EXCLUDED_ZERO_DENOMINATOR', 'INSUFFICIENT_DATA');

ALTER TABLE "organizations"
  ADD COLUMN "defaultForecastMethod" TEXT NOT NULL DEFAULT 'MA_30',
  ADD COLUMN "stockoutHorizonDays" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN "stockoutHighRiskBufferPct" INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN "weightedForecastConfigJson" JSONB;

ALTER TABLE "demand_forecasts"
  ADD COLUMN "scopeKey" TEXT NOT NULL DEFAULT 'SKU_TOTAL',
  ADD COLUMN "proj7d" DECIMAL(14,4),
  ADD COLUMN "proj15d" DECIMAL(14,4),
  ADD COLUMN "proj30d" DECIMAL(14,4),
  ADD COLUMN "proj60d" DECIMAL(14,4),
  ADD COLUMN "proj90d" DECIMAL(14,4),
  ADD COLUMN "windowStartDate" DATE,
  ADD COLUMN "windowEndDate" DATE,
  ADD COLUMN "grossUnitsSold" INTEGER,
  ADD COLUMN "returnedUnits" INTEGER,
  ADD COLUMN "stockoutSuppressedDays" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "formulaVersion" TEXT,
  ADD COLUMN "warningsJson" JSONB,
  ADD COLUMN "isLatest" BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX "demand_forecasts_organizationId_isLatest_methodCode_idx"
  ON "demand_forecasts"("organizationId", "isLatest", "methodCode");

ALTER TABLE "forecast_accuracies"
  ADD COLUMN "scopeKey" TEXT NOT NULL DEFAULT 'SKU_TOTAL',
  ADD COLUMN "methodCode" TEXT NOT NULL DEFAULT 'MA_30',
  ADD COLUMN "wape" DECIMAL(8,4),
  ADD COLUMN "status" "ForecastAccuracyStatus" NOT NULL DEFAULT 'COMPUTED',
  ADD COLUMN "explanation" TEXT,
  ADD COLUMN "sourceDatesJson" JSONB;

CREATE UNIQUE INDEX "forecast_accuracies_organizationId_skuId_scopeKey_methodCode_periodStart_periodEnd_key"
  ON "forecast_accuracies"("organizationId", "skuId", "scopeKey", "methodCode", "periodStart", "periodEnd");

CREATE TABLE "stockout_risk_snapshots" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "skuId" UUID NOT NULL,
  "warehouseId" UUID NOT NULL,
  "riskLabel" "StockoutRiskLabel" NOT NULL,
  "availableQty" INTEGER,
  "eligibleInboundQty" INTEGER NOT NULL DEFAULT 0,
  "forecastMethod" TEXT NOT NULL,
  "forecastDailyDemand" DECIMAL(14,4),
  "simpleStockCoverDays" DECIMAL(14,4),
  "timePhasedStockoutDate" DATE,
  "daysUntilStockout" INTEGER,
  "firstShortageBeforeInbound" BOOLEAN NOT NULL DEFAULT false,
  "supplierLeadTimeDays" INTEGER,
  "feasibleReplenishmentDate" DATE,
  "reorderPointQty" DECIMAL(14,4),
  "highRiskThresholdQty" DECIMAL(14,4),
  "planningHorizonDays" INTEGER NOT NULL DEFAULT 30,
  "latestInventoryAt" TIMESTAMPTZ(6),
  "latestSalesDate" DATE,
  "projectedCurveJson" JSONB NOT NULL,
  "thresholdExplanation" TEXT NOT NULL,
  "warningsJson" JSONB NOT NULL,
  "calculatedAt" TIMESTAMPTZ(6) NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stockout_risk_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "stockout_risk_snapshots_organizationId_skuId_warehouseId_key" ON "stockout_risk_snapshots"("organizationId", "skuId", "warehouseId");
CREATE UNIQUE INDEX "stockout_risk_snapshots_organizationId_id_key" ON "stockout_risk_snapshots"("organizationId", "id");
CREATE INDEX "stockout_risk_snapshots_organizationId_riskLabel_idx" ON "stockout_risk_snapshots"("organizationId", "riskLabel");
CREATE INDEX "stockout_risk_snapshots_organizationId_warehouseId_riskLabel_idx" ON "stockout_risk_snapshots"("organizationId", "warehouseId", "riskLabel");

ALTER TABLE "stockout_risk_snapshots" ADD CONSTRAINT "stockout_risk_snapshots_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stockout_risk_snapshots" ADD CONSTRAINT "stockout_risk_snapshots_organizationId_skuId_fkey" FOREIGN KEY ("organizationId", "skuId") REFERENCES "skus"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stockout_risk_snapshots" ADD CONSTRAINT "stockout_risk_snapshots_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
