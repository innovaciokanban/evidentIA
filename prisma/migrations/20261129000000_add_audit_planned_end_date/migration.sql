-- Periodo planificado de auditoría.
-- Migración aditiva y no destructiva. plannedDate conserva su significado histórico
-- como fecha de inicio; no se inventan fechas de finalización existentes.

ALTER TABLE "Audit" ADD COLUMN "plannedEndDate" TIMESTAMP(3);

CREATE INDEX "Audit_plannedEndDate_idx" ON "Audit"("plannedEndDate");
