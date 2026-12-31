-- CreateEnum
CREATE TYPE "WorkflowRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "AgentRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "workflow_runs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "trigger" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "activeSlot" TEXT,
    "status" "WorkflowRunStatus" NOT NULL DEFAULT 'QUEUED',
    "agentKeysJson" JSONB NOT NULL,
    "sourceLabel" TEXT,
    "triggeredByUserId" UUID,
    "heartbeatAt" TIMESTAMPTZ(6),
    "startedAt" TIMESTAMPTZ(6),
    "completedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_runs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "workflowRunId" UUID NOT NULL,
    "agentKey" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "status" "AgentRunStatus" NOT NULL DEFAULT 'QUEUED',
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMPTZ(6),
    "completedAt" TIMESTAMPTZ(6),
    "durationMs" INTEGER,
    "recordsProcessed" INTEGER,
    "recommendationsCount" INTEGER,
    "findingsJson" JSONB,
    "errorMessage" TEXT,
    "skipReason" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_settings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "agentKey" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "scheduleJson" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "agent_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "workflow_runs_organizationId_createdAt_idx" ON "workflow_runs"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "workflow_runs_status_heartbeatAt_idx" ON "workflow_runs"("status", "heartbeatAt");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_runs_organizationId_id_key" ON "workflow_runs"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_runs_organizationId_idempotencyKey_key" ON "workflow_runs"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_runs_organizationId_activeSlot_key" ON "workflow_runs"("organizationId", "activeSlot");

-- CreateIndex
CREATE INDEX "agent_runs_organizationId_agentKey_createdAt_idx" ON "agent_runs"("organizationId", "agentKey", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "agent_runs_organizationId_id_key" ON "agent_runs"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "agent_runs_organizationId_workflowRunId_agentKey_key" ON "agent_runs"("organizationId", "workflowRunId", "agentKey");

-- CreateIndex
CREATE UNIQUE INDEX "agent_settings_organizationId_id_key" ON "agent_settings"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "agent_settings_organizationId_agentKey_key" ON "agent_settings"("organizationId", "agentKey");

-- AddForeignKey
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_triggeredByUserId_fkey" FOREIGN KEY ("triggeredByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_organizationId_workflowRunId_fkey" FOREIGN KEY ("organizationId", "workflowRunId") REFERENCES "workflow_runs"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_settings" ADD CONSTRAINT "agent_settings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

