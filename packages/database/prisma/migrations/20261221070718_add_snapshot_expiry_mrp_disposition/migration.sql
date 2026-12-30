-- CreateEnum
CREATE TYPE "InventoryDisposition" AS ENUM ('SELLABLE', 'UNSELLABLE', 'UNKNOWN');

-- AlterTable
ALTER TABLE "inventory_snapshot_items" ADD COLUMN     "disposition" "InventoryDisposition",
ADD COLUMN     "expiryDate" TIMESTAMPTZ(6),
ADD COLUMN     "mrp" DECIMAL(14,2);
