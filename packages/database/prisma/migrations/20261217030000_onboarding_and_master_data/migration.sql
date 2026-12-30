-- AlterTable
ALTER TABLE "organizations"
ADD COLUMN     "industry" TEXT,
ADD COLUMN     "salesChannelsJson" JSONB,
ADD COLUMN     "targetStockCoverageDays" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "safetyStockMethod" TEXT NOT NULL DEFAULT 'DAYS_OF_COVER',
ADD COLUMN     "onboardingStep" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "onboardingStateJson" JSONB,
ADD COLUMN     "onboardingCompletedAt" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "products"
ADD COLUMN     "description" TEXT;

-- AlterTable
ALTER TABLE "skus"
ADD COLUMN     "variant" TEXT,
ADD COLUMN     "barcode" TEXT,
ADD COLUMN     "costBasis" TEXT;

-- AlterTable
ALTER TABLE "warehouses"
ADD COLUMN     "address" TEXT,
ADD COLUMN     "timezone" TEXT,
ADD COLUMN     "notes" TEXT;

-- AlterTable
ALTER TABLE "suppliers"
ADD COLUMN     "contactPerson" TEXT,
ADD COLUMN     "phone" TEXT,
ADD COLUMN     "address" TEXT,
ADD COLUMN     "paymentTerms" TEXT,
ADD COLUMN     "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'INR',
ADD COLUMN     "defaultMoqUnits" INTEGER,
ADD COLUMN     "moqNotes" TEXT;

-- AlterTable
ALTER TABLE "supplier_skus"
ADD COLUMN     "orderMultiple" INTEGER,
ADD COLUMN     "leadTimeDays" INTEGER;

-- CreateIndex
CREATE INDEX "products_organizationId_isActive_idx" ON "products"("organizationId", "isActive");
CREATE INDEX "skus_organizationId_isActive_idx" ON "skus"("organizationId", "isActive");
CREATE INDEX "skus_organizationId_barcode_idx" ON "skus"("organizationId", "barcode");
CREATE INDEX "warehouses_organizationId_isActive_idx" ON "warehouses"("organizationId", "isActive");
CREATE INDEX "suppliers_organizationId_isActive_idx" ON "suppliers"("organizationId", "isActive");
