-- Stage 14, 15 & 16: Outcomes Measurement, AI Decision Assistant & Alerts/Reports Monitoring

CREATE TYPE "ImpactMeasurementStage" AS ENUM (
  'ESTIMATED_OPPORTUNITY',
  'APPROVED_ACTION',
  'EXECUTED_ACTION',
  'REALISED_IMPACT',
  'UNVERIFIED_IMPACT'
);

ALTER TABLE "purchase_orders"
  ADD COLUMN "actualFirstReceiptAt" TIMESTAMPTZ(6),
  ADD COLUMN "actualFinalReceiptAt" TIMESTAMPTZ(6),
  ADD COLUMN "supplierDelayDays" INTEGER,
  ADD COLUMN "cancellationReason" TEXT;

ALTER TABLE "purchase_order_items"
  ADD COLUMN "approvedQty" INTEGER,
  ADD COLUMN "draftQty" INTEGER,
  ADD COLUMN "confirmedQty" INTEGER,
  ADD COLUMN "lineStatus" TEXT NOT NULL DEFAULT 'OPEN';

ALTER TABLE "stock_transfers"
  ADD COLUMN "actualDelayDays" INTEGER,
  ADD COLUMN "cancellationReason" TEXT;

ALTER TABLE "stock_transfer_items"
  ADD COLUMN "approvedQty" INTEGER,
  ADD COLUMN "draftQty" INTEGER;

ALTER TABLE "recommendations"
  ADD COLUMN "createdByUserId" UUID,
  ADD COLUMN "reviewedByUserId" UUID,
  ADD COLUMN "reviewedAt" TIMESTAMPTZ(6),
  ADD COLUMN "approvedByUserId" UUID,
  ADD COLUMN "approvedAt" TIMESTAMPTZ(6),
  ADD COLUMN "editedByUserId" UUID,
  ADD COLUMN "editedAt" TIMESTAMPTZ(6),
  ADD COLUMN "rejectedByUserId" UUID,
  ADD COLUMN "rejectedAt" TIMESTAMPTZ(6),
  ADD COLUMN "rejectionReason" TEXT,
  ADD COLUMN "completedByUserId" UUID,
  ADD COLUMN "completedAt" TIMESTAMPTZ(6),
  ADD COLUMN "completionNote" TEXT,
  ADD COLUMN "originalRecommendedQty" INTEGER,
  ADD COLUMN "approvedQty" INTEGER;

ALTER TABLE "recommendations"
  ADD CONSTRAINT "recommendations_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "recommendations_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "recommendations_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "recommendations_editedByUserId_fkey" FOREIGN KEY ("editedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "recommendations_rejectedByUserId_fkey" FOREIGN KEY ("rejectedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "recommendations_completedByUserId_fkey" FOREIGN KEY ("completedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "recommendation_outcomes" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "recommendationId" UUID NOT NULL,
  "purchaseOrderId" UUID,
  "stockTransferId" UUID,
  "impactStage" "ImpactMeasurementStage" NOT NULL DEFAULT 'ESTIMATED_OPPORTUNITY',
  "suggestedQty" INTEGER,
  "approvedQty" INTEGER,
  "draftQty" INTEGER,
  "actualExecutedQty" INTEGER,
  "confirmedQty" INTEGER,
  "receivedQty" INTEGER,
  "discrepancyQty" INTEGER,
  "expectedDate" TIMESTAMPTZ(6),
  "actualDate" TIMESTAMPTZ(6),
  "delayDays" INTEGER,
  "finalExecutionStatus" TEXT NOT NULL DEFAULT 'PROPOSED',
  "baselineAvailableQty" INTEGER,
  "baselineDailyDemand" DECIMAL(14,4),
  "baselineStockCoverDays" DECIMAL(14,4),
  "baselineUnitCost" DECIMAL(14,2),
  "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'INR',
  "estimatedOpportunityValue" DECIMAL(14,2),
  "realisedImpactValue" DECIMAL(14,2),
  "measurementRuleVersion" TEXT NOT NULL DEFAULT 'outcome-v1',
  "measurementExplanation" TEXT NOT NULL,
  "verificationWarningsJson" JSONB,
  "customerNotes" TEXT,
  "customerEvidenceRef" TEXT,
  "measuredAt" TIMESTAMPTZ(6) NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "recommendation_outcomes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "recommendation_outcomes_recommendationId_key" ON "recommendation_outcomes"("recommendationId");
CREATE UNIQUE INDEX "recommendation_outcomes_organizationId_id_key" ON "recommendation_outcomes"("organizationId", "id");
CREATE INDEX "recommendation_outcomes_organizationId_impactStage_idx" ON "recommendation_outcomes"("organizationId", "impactStage");
CREATE INDEX "recommendation_outcomes_organizationId_finalExecutionStatus_idx" ON "recommendation_outcomes"("organizationId", "finalExecutionStatus");

ALTER TABLE "recommendation_outcomes"
  ADD CONSTRAINT "recommendation_outcomes_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "recommendation_outcomes_organizationId_recommendationId_fkey" FOREIGN KEY ("organizationId", "recommendationId") REFERENCES "recommendations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "recommendation_outcomes_organizationId_purchaseOrderId_fkey" FOREIGN KEY ("organizationId", "purchaseOrderId") REFERENCES "purchase_orders"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT "recommendation_outcomes_organizationId_stockTransferId_fkey" FOREIGN KEY ("organizationId", "stockTransferId") REFERENCES "stock_transfers"("organizationId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "inventory_alerts"
  ADD COLUMN "issueKey" TEXT,
  ADD COLUMN "assignedToUserId" UUID,
  ADD COLUMN "resolvedByUserId" UUID,
  ADD COLUMN "resolvedAt" TIMESTAMPTZ(6),
  ADD COLUMN "dismissedReason" TEXT,
  ADD COLUMN "reopenedCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "recommendedAction" TEXT,
  ADD COLUMN "evidenceJson" JSONB,
  ADD COLUMN "sourceDataJson" JSONB,
  ADD COLUMN "lastEvaluatedAt" TIMESTAMPTZ(6);

ALTER TABLE "inventory_alerts"
  ADD CONSTRAINT "inventory_alerts_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "inventory_alerts_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "inventory_alerts_organizationId_issueKey_idx" ON "inventory_alerts"("organizationId", "issueKey");
CREATE INDEX "inventory_alerts_organizationId_status_assignedToUserId_idx" ON "inventory_alerts"("organizationId", "status", "assignedToUserId");

CREATE TABLE "inventory_alert_actions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "alertId" UUID NOT NULL,
  "actorUserId" UUID,
  "action" TEXT NOT NULL,
  "note" TEXT,
  "actedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_alert_actions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "inventory_alert_actions_organizationId_id_key" ON "inventory_alert_actions"("organizationId", "id");
CREATE INDEX "inventory_alert_actions_organizationId_alertId_actedAt_idx" ON "inventory_alert_actions"("organizationId", "alertId", "actedAt");

ALTER TABLE "inventory_alert_actions"
  ADD CONSTRAINT "inventory_alert_actions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "inventory_alert_actions_organizationId_alertId_fkey" FOREIGN KEY ("organizationId", "alertId") REFERENCES "inventory_alerts"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "inventory_alert_actions_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "assistant_conversations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "assistant_conversations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "assistant_conversations_organizationId_id_key" ON "assistant_conversations"("organizationId", "id");
CREATE INDEX "assistant_conversations_organizationId_userId_updatedAt_idx" ON "assistant_conversations"("organizationId", "userId", "updatedAt");

ALTER TABLE "assistant_conversations"
  ADD CONSTRAINT "assistant_conversations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "assistant_conversations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "assistant_messages" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "conversationId" UUID NOT NULL,
  "role" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "intent" TEXT,
  "toolCallsJson" JSONB,
  "citationsJson" JSONB,
  "supportingValuesJson" JSONB,
  "recommendedAction" TEXT,
  "calculationExplanation" TEXT,
  "dataTimestamp" TEXT,
  "assumptionsJson" JSONB,
  "warningsJson" JSONB,
  "providerUsed" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "assistant_messages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "assistant_messages_organizationId_id_key" ON "assistant_messages"("organizationId", "id");
CREATE INDEX "assistant_messages_organizationId_conversationId_createdAt_idx" ON "assistant_messages"("organizationId", "conversationId", "createdAt");

ALTER TABLE "assistant_messages"
  ADD CONSTRAINT "assistant_messages_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "assistant_messages_organizationId_conversationId_fkey" FOREIGN KEY ("organizationId", "conversationId") REFERENCES "assistant_conversations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
