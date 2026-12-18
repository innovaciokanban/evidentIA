-- Add current outcomes without rewriting historical checklist results.
ALTER TYPE "AuditChecklistResult" ADD VALUE IF NOT EXISTS 'OPPORTUNITY';
ALTER TYPE "AuditChecklistResult" ADD VALUE IF NOT EXISTS 'OBSERVATION';
