-- CreateEnum
CREATE TYPE "PublicInquiryType" AS ENUM ('CONTACT', 'DEMO_REQUEST');

-- CreateEnum
CREATE TYPE "PublicInquiryStatus" AS ENUM ('NEW', 'REVIEWED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "public_inquiries" (
    "id" UUID NOT NULL,
    "type" "PublicInquiryType" NOT NULL,
    "status" "PublicInquiryStatus" NOT NULL DEFAULT 'NEW',
    "fullName" TEXT NOT NULL,
    "workEmail" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "phone" TEXT,
    "topic" TEXT,
    "warehouseBand" TEXT,
    "skuBand" TEXT,
    "primaryChallenge" TEXT,
    "message" TEXT,
    "sourcePath" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "public_inquiries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "public_inquiries_type_status_createdAt_idx" ON "public_inquiries"("type", "status", "createdAt");
CREATE INDEX "public_inquiries_workEmail_idx" ON "public_inquiries"("workEmail");
