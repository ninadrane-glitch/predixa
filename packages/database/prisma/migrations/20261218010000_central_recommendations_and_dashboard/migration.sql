-- Stage 12 & 13: Central Recommendation Engine Versioning, Duplicate Prevention & Lifecycle

ALTER TYPE "RecommendationType" ADD VALUE IF NOT EXISTS 'DATA_QUALITY_ISSUE';
ALTER TYPE "RecommendationType" ADD VALUE IF NOT EXISTS 'MONITOR_NO_ACTION';

CREATE TYPE "RecommendationLifecycleStatus" AS ENUM (
  'NEW',
  'UNDER_REVIEW',
  'APPROVED',
  'REJECTED',
  'EDITED',
  'IN_PROGRESS',
  'COMPLETED',
  'EXPIRED'
);

ALTER TYPE "RecommendationActionStatus" ADD VALUE IF NOT EXISTS 'EDITED';
ALTER TYPE "RecommendationActionStatus" ADD VALUE IF NOT EXISTS 'ASSIGNED';
ALTER TYPE "RecommendationActionStatus" ADD VALUE IF NOT EXISTS 'IN_PROGRESS';
ALTER TYPE "RecommendationActionStatus" ADD VALUE IF NOT EXISTS 'COMPLETED';
ALTER TYPE "RecommendationActionStatus" ADD VALUE IF NOT EXISTS 'EXPIRED';
ALTER TYPE "RecommendationActionStatus" ADD VALUE IF NOT EXISTS 'COMMENTED';

ALTER TABLE "recommendations"
  ADD COLUMN "issueKey" TEXT,
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "priorityReason" TEXT,
  ADD COLUMN "lifecycleStatus" "RecommendationLifecycleStatus" NOT NULL DEFAULT 'NEW',
  ADD COLUMN "currentCondition" TEXT,
  ADD COLUMN "recommendedAction" TEXT,
  ADD COLUMN "ruleVersion" TEXT,
  ADD COLUMN "dataFreshnessJson" JSONB,
  ADD COLUMN "warningsJson" JSONB,
  ADD COLUMN "expiresAt" TIMESTAMPTZ(6);

ALTER TABLE "recommendation_evidences"
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

CREATE INDEX "recommendations_organizationId_issueKey_lifecycleStatus_idx"
  ON "recommendations"("organizationId", "issueKey", "lifecycleStatus");
CREATE INDEX "recommendations_organizationId_lifecycleStatus_priorityScore_idx"
  ON "recommendations"("organizationId", "lifecycleStatus", "priorityScore");
