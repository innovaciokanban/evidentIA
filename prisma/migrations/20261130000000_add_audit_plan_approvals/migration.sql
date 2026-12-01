-- Solicitudes de aprobacion del plan de auditoria.
-- Migracion aditiva: crea solamente el modelo, enum, indices y relaciones nuevas.
-- No modifica ni elimina planes o datos existentes.

CREATE TYPE "AuditPlanApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'RETURNED', 'CANCELLED');

CREATE TABLE "AuditPlanApproval" (
    "id" TEXT NOT NULL,
    "auditPlanId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "approverId" TEXT NOT NULL,
    "status" "AuditPlanApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requestComment" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "resolutionComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditPlanApproval_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AuditPlanApproval_pending_auditPlanId_key"
    ON "AuditPlanApproval"("auditPlanId")
    WHERE "status" = 'PENDING';
CREATE INDEX "AuditPlanApproval_auditPlanId_createdAt_idx"
    ON "AuditPlanApproval"("auditPlanId", "createdAt");
CREATE INDEX "AuditPlanApproval_requestedById_idx"
    ON "AuditPlanApproval"("requestedById");
CREATE INDEX "AuditPlanApproval_approverId_status_idx"
    ON "AuditPlanApproval"("approverId", "status");
CREATE INDEX "AuditPlanApproval_decidedById_idx"
    ON "AuditPlanApproval"("decidedById");
CREATE INDEX "AuditPlanApproval_status_idx"
    ON "AuditPlanApproval"("status");

ALTER TABLE "AuditPlanApproval" ADD CONSTRAINT "AuditPlanApproval_auditPlanId_fkey"
    FOREIGN KEY ("auditPlanId") REFERENCES "AuditPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditPlanApproval" ADD CONSTRAINT "AuditPlanApproval_requestedById_fkey"
    FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditPlanApproval" ADD CONSTRAINT "AuditPlanApproval_approverId_fkey"
    FOREIGN KEY ("approverId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditPlanApproval" ADD CONSTRAINT "AuditPlanApproval_decidedById_fkey"
    FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
