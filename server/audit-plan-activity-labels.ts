import type { AuditPlanActivityType } from '@prisma/client'

export const auditPlanActivityTypeLabels: Record<AuditPlanActivityType, string> = {
  OPENING_MEETING: 'Reunión de apertura',
  DOCUMENT_REVIEW: 'Revisión documental',
  INTERVIEW: 'Entrevista',
  PROCESS_REVIEW: 'Revisión del proceso',
  CLOSING_MEETING: 'Reunión de cierre',
  OTHER: 'Otra actividad',
}
