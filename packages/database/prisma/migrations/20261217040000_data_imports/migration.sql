-- AlterEnum
ALTER TYPE "DatasetType" ADD VALUE 'STOCK_TRANSFERS';
ALTER TYPE "DatasetType" ADD VALUE 'PRODUCT_COSTS';

-- AlterEnum
ALTER TYPE "ImportJobStatus" ADD VALUE 'PENDING_CONFIRMATION';

-- AlterTable
ALTER TABLE "import_jobs"
ADD COLUMN     "sheetName" TEXT,
ADD COLUMN     "sourceSystemName" TEXT,
ADD COLUMN     "snapshotAt" TIMESTAMPTZ(6),
ADD COLUMN     "logicalKey" TEXT,
ADD COLUMN     "columnMapJson" JSONB,
ADD COLUMN     "duplicateRows" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "unmappedSkuRows" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "unmappedWarehouseRows" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "createdSnapshotsCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "errorMessage" TEXT;

-- CreateTable
CREATE TABLE "import_file_payloads" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "importJobId" UUID NOT NULL,
    "mimeType" TEXT NOT NULL,
    "contentBytes" BYTEA NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_file_payloads_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "inventory_snapshots"
ADD COLUMN     "logicalSnapshotKey" TEXT;

-- AlterTable
ALTER TABLE "sales_daily"
ADD COLUMN     "sourceSystemId" UUID,
ADD COLUMN     "importJobId" UUID,
ADD COLUMN     "logicalRowKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "import_file_payloads_importJobId_key" ON "import_file_payloads"("importJobId");
CREATE UNIQUE INDEX "import_file_payloads_organizationId_id_key" ON "import_file_payloads"("organizationId", "id");
CREATE INDEX "import_jobs_organizationId_datasetType_fileHash_idx" ON "import_jobs"("organizationId", "datasetType", "fileHash");
CREATE INDEX "import_jobs_organizationId_logicalKey_idx" ON "import_jobs"("organizationId", "logicalKey");
CREATE UNIQUE INDEX "inventory_snapshots_organizationId_logicalSnapshotKey_key" ON "inventory_snapshots"("organizationId", "logicalSnapshotKey");
CREATE UNIQUE INDEX "sales_daily_organizationId_logicalRowKey_key" ON "sales_daily"("organizationId", "logicalRowKey");

-- AddForeignKey
ALTER TABLE "import_file_payloads" ADD CONSTRAINT "import_file_payloads_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "import_file_payloads" ADD CONSTRAINT "import_file_payloads_organizationId_importJobId_fkey" FOREIGN KEY ("organizationId", "importJobId") REFERENCES "import_jobs"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sales_daily" ADD CONSTRAINT "sales_daily_organizationId_sourceSystemId_fkey" FOREIGN KEY ("organizationId", "sourceSystemId") REFERENCES "source_systems"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "sales_daily" ADD CONSTRAINT "sales_daily_organizationId_importJobId_fkey" FOREIGN KEY ("organizationId", "importJobId") REFERENCES "import_jobs"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
