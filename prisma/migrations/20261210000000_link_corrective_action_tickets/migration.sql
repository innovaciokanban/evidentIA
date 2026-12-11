-- Prepared only. Apply this migration through the normal deployment process.
ALTER TABLE "Ticket" ADD COLUMN "auditCorrectiveActionId" TEXT;

CREATE UNIQUE INDEX "Ticket_auditCorrectiveActionId_key" ON "Ticket"("auditCorrectiveActionId");

ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_auditCorrectiveActionId_fkey"
  FOREIGN KEY ("auditCorrectiveActionId") REFERENCES "AuditCorrectiveAction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
