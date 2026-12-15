-- Additive audit-plan completion fields.
-- Existing rows remain unchanged: completedAt and completionSummary are NULL.

ALTER TYPE "AuditPlanStatus" ADD VALUE 'FINALIZADO' BEFORE 'CANCELLED';

ALTER TABLE "AuditPlan"
    ADD COLUMN "completedAt" TIMESTAMP(3),
    ADD COLUMN "completionSummary" JSONB;
