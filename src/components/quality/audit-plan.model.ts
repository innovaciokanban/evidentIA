import type { AuditPlanActivity, AuditPlanActivityStatus, AuditPlanActivityType, AuditPlanStatus, AuditTeamMember } from '../../types'

export const auditPlanStatusLabels: Record<AuditPlanStatus, string> = {
  DRAFT: 'Borrador',
  READY: 'Listo para aprobación',
  APPROVED: 'Aprobado',
  FINALIZADO: 'Finalizado',
  CANCELLED: 'Cancelado',
}

export const auditPlanActivityTypeLabels: Record<AuditPlanActivityType, string> = {
  OPENING_MEETING: 'Reunión de apertura',
  DOCUMENT_REVIEW: 'Revisión documental',
  INTERVIEW: 'Entrevista',
  PROCESS_REVIEW: 'Revisión del proceso',
  CLOSING_MEETING: 'Reunión de cierre',
  OTHER: 'Otra actividad',
}

export const auditPlanActivityStatusLabels: Record<AuditPlanActivityStatus, string> = {
  PLANNED: 'Planificada',
  IN_PROGRESS: 'En curso',
  COMPLETED: 'Completada',
  CANCELLED: 'Retirada',
}

export const auditPlanMethodologyOptions = [
  'Revisión documental',
  'Entrevistas',
  'Observación directa',
  'Inspección',
  'Análisis de datos',
  'Trazabilidad de procesos',
  'Metodología combinada',
  'Otra',
] as const

export const auditPlanSamplingMethodOptions = [
  'Aleatorio simple',
  'Sistemático',
  'Estratificado',
  'Basado en juicio profesional',
  'Basado en riesgos',
  'Por conveniencia',
  'Revisión del 100 %',
  'No aplica',
  'Otro',
] as const

export type AuditPlanDraft = {
  methodology: string
  samplingMethod: string
  resources: string
  notes: string
}

export const emptyAuditPlanDraft: AuditPlanDraft = {
  methodology: '',
  samplingMethod: '',
  resources: '',
  notes: '',
}

export type AuditPlanActivityDraft = {
  type: AuditPlanActivityType
  title: string
  description: string
  scheduledStart: string
  scheduledEnd: string
  location: string
  locationMode: AuditPlanActivityLocationMode
  locationDetails: string
  locationOtherDescription: string
  responsibleId: string
  processId: string
  otherProcess: string
  auditorIds: string[]
  notes: string
}

export type AuditPlanActivityLocationMode = '' | 'PRESENCIAL' | 'VIRTUAL' | 'HYBRID' | 'OTHER'
export const otherProcessOption = '__OTHER__'

export const auditPlanActivityLocationLabels: Record<Exclude<AuditPlanActivityLocationMode, ''>, string> = {
  PRESENCIAL: 'Presencial',
  VIRTUAL: 'Virtual',
  HYBRID: 'Híbrida',
  OTHER: 'Otro',
}

export const otherProcessNotePrefix = '[EVIDENTIA:PROCESO_NO_CATALOGADO] '

const parseActivityLocation = (location: string | null | undefined): Pick<AuditPlanActivityDraft, 'locationMode' | 'locationDetails' | 'locationOtherDescription'> => {
  const value = location?.trim() ?? ''
  if (!value) return { locationMode: '', locationDetails: '', locationOtherDescription: '' }
  const knownMode = (Object.entries(auditPlanActivityLocationLabels) as Array<[Exclude<AuditPlanActivityLocationMode, ''>, string]>).find(([mode, label]) => mode !== 'OTHER' && (value === label || value.startsWith(`${label} · `)))
  if (knownMode) {
    return { locationMode: knownMode[0], locationDetails: value.slice(knownMode[1].length).replace(/^ · /, ''), locationOtherDescription: '' }
  }
  const otherMatch = value.match(/^Otro · (.*?)(?: · Ubicación: (.*))?$/)
  if (otherMatch) return { locationMode: 'OTHER', locationOtherDescription: otherMatch[1], locationDetails: otherMatch[2] ?? '' }
  return { locationMode: 'OTHER', locationDetails: '', locationOtherDescription: value }
}

export const serializeActivityLocation = (draft: AuditPlanActivityDraft): string | null => {
  if (!draft.locationMode) return draft.location.trim() || null
  if (draft.locationMode === 'OTHER') {
    const description = draft.locationOtherDescription.trim()
    if (!description) return null
    return `Otro · ${description}${draft.locationDetails.trim() ? ` · Ubicación: ${draft.locationDetails.trim()}` : ''}`
  }
  const label = auditPlanActivityLocationLabels[draft.locationMode]
  return `${label}${draft.locationDetails.trim() ? ` · ${draft.locationDetails.trim()}` : ''}`
}

export const customProcessFromNotes = (notes: string | null | undefined): string => {
  const line = notes?.split('\n').find((item) => item.startsWith(otherProcessNotePrefix) && item.slice(otherProcessNotePrefix.length).trim())
  return line ? line.slice(otherProcessNotePrefix.length).trim() : ''
}

export const activityNotesWithoutCustomProcess = (notes: string | null | undefined): string =>
  (notes ?? '').split('\n').filter((line) => !line.startsWith(otherProcessNotePrefix)).join('\n').trim()

export const serializeActivityNotes = (draft: AuditPlanActivityDraft): string | null => {
  const values = [
    draft.otherProcess.trim() ? `${otherProcessNotePrefix}${draft.otherProcess.trim()}` : '',
    activityNotesWithoutCustomProcess(draft.notes),
  ].filter(Boolean)
  return values.length > 0 ? values.join('\n') : null
}

export const emptyAuditPlanActivityDraft: AuditPlanActivityDraft = {
  type: 'OTHER',
  title: '',
  description: '',
  scheduledStart: '',
  scheduledEnd: '',
  location: '',
  locationMode: '',
  locationDetails: '',
  locationOtherDescription: '',
  responsibleId: '',
  processId: '',
  otherProcess: '',
  auditorIds: [],
  notes: '',
}

const pad = (value: number): string => String(value).padStart(2, '0')

export const toDateTimeLocal = (value: string | null | undefined): string => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export const toIsoDateTime = (value: string): string => new Date(value).toISOString()

export const activityDraftFromActivity = (activity: AuditPlanActivity): AuditPlanActivityDraft => ({
  type: activity.type,
  title: activity.title,
  description: activity.description ?? '',
  scheduledStart: toDateTimeLocal(activity.scheduledStart),
  scheduledEnd: toDateTimeLocal(activity.scheduledEnd),
  location: activity.location ?? '',
  ...parseActivityLocation(activity.location),
  responsibleId: activity.responsible?.id ?? '',
  processId: customProcessFromNotes(activity.notes) ? otherProcessOption : (activity.process?.id ?? ''),
  otherProcess: customProcessFromNotes(activity.notes),
  auditorIds: (activity.auditors ?? []).map((auditor) => auditor.teamMemberId),
  notes: activityNotesWithoutCustomProcess(activity.notes),
})

export const validateActivityDraft = (draft: AuditPlanActivityDraft): string => {
  if (draft.title.trim().length < 3) return 'El título debe tener al menos 3 caracteres.'
  if (!draft.scheduledStart || !draft.scheduledEnd) return 'Indica la fecha y hora de inicio y fin.'
  const start = new Date(draft.scheduledStart)
  const end = new Date(draft.scheduledEnd)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 'Las fechas de la actividad no son válidas.'
  if (start >= end) return 'La hora de fin debe ser posterior a la hora de inicio.'
  if (draft.locationMode === 'OTHER' && draft.locationOtherDescription.trim().length < 1) return 'Especifica la modalidad o el lugar para la opción Otro.'
  if (draft.processId === otherProcessOption && draft.otherProcess.trim().length < 1) return 'Especifica el proceso vinculado cuando selecciones Otro.'
  return ''
}

export const activeActivities = (activities: AuditPlanActivity[]): AuditPlanActivity[] => activities
  .filter((activity) => activity.status !== 'CANCELLED')
  .slice()
  .sort((left, right) => new Date(left.scheduledStart).getTime() - new Date(right.scheduledStart).getTime())

export const independenceSummary = (members: AuditTeamMember[]) => ({
  total: members.length,
  clear: members.filter((member) => member.independenceStatus === 'CLEAR').length,
  pending: members.filter((member) => member.independenceStatus === 'PENDING').length,
  conflicts: members.filter((member) => member.independenceStatus === 'CONFLICT').length,
  mitigated: members.filter((member) => member.independenceStatus === 'MITIGATED').length,
  leaders: members.filter((member) => member.role === 'LEAD').length,
})

export const independenceSummaryLabel = (members: AuditTeamMember[]): string => {
  const summary = independenceSummary(members)
  if (summary.total === 0) return 'Sin equipo auditor'
  if (summary.conflicts > 0) return 'Conflicto abierto'
  if (summary.pending > 0) return 'Evaluaciones pendientes'
  if (summary.mitigated > 0) return 'Con mitigaciones documentadas'
  return 'Evaluado sin conflictos'
}
