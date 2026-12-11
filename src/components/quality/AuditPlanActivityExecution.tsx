import { useEffect, useState } from 'react'
import { api, ApiError } from '../../api'
import type {
  Audit,
  AuditPlan,
  AuditPlanActivity,
  AuditActivityExecutionResult,
} from '../../types'
import { askConfirm } from '../ui/useConfirm'
import { ResourceLinksPanel } from './ResourceLinksPanel'

const executionResultLabels: Record<AuditActivityExecutionResult, string> = {
  SATISFACTORY: 'Satisfactoria',
  PARTIAL: 'Parcial',
  ISSUE: 'Con incidencia',
  NOT_APPLICABLE: 'No aplica',
}

const resourceLabels = {
  checklistItems: 'Ítems de checklist',
  evidences: 'Evidencias URL',
  evidenceFiles: 'Archivos PDF',
  findings: 'Hallazgos',
} as const

type ResourceKey = keyof typeof resourceLabels
type ResourceIds = Record<ResourceKey, string[]>

type AuditPlanActivityExecutionProps = {
  audit: Audit
  plan: AuditPlan
  activity: AuditPlanActivity
  canWrite: boolean
  readOnly: boolean
  onUpdated: (plan: AuditPlan) => void
  onNotice: (message: string) => void
  onOpenChecklistItem: (itemId: string) => void
  onCreateChecklistItem: (activity: AuditPlanActivity) => void
  onRequestChecklistProposals: (activity: AuditPlanActivity) => void
  onCreateFinding: (activity: AuditPlanActivity) => void
  onOpenFinding: (findingId: string) => void
  onOpenEvidence?: (kind: 'url' | 'pdf', evidenceId: string) => void
}

const errorMessage = (error: unknown, fallback: string): string => error instanceof ApiError ? error.message : fallback

const resourceIdsFromActivity = (activity: AuditPlanActivity): ResourceIds => ({
  checklistItems: (activity.resources?.checklistItems ?? []).map((item) => item.id),
  evidences: (activity.resources?.evidences ?? []).map((evidence) => evidence.id),
  evidenceFiles: (activity.resources?.evidenceFiles ?? []).map((file) => file.id),
  findings: (activity.resources?.findings ?? []).map((finding) => finding.id),
})

const formatExecutionDate = (value: string | null | undefined): string => value
  ? new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : 'Pendiente'

export function AuditPlanActivityExecution({ audit, plan, activity, canWrite, readOnly, onUpdated, onNotice, onOpenChecklistItem, onCreateChecklistItem, onRequestChecklistProposals, onCreateFinding, onOpenFinding, onOpenEvidence = () => {} }: AuditPlanActivityExecutionProps) {
  const execution = activity.execution
  const [result, setResult] = useState<AuditActivityExecutionResult | ''>(execution?.result ?? '')
  const [observations, setObservations] = useState(execution?.observations ?? '')
  const linkedIds = resourceIdsFromActivity(activity)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [findingPickerOpen, setFindingPickerOpen] = useState(false)

  const canManage = canWrite && !readOnly
  const canExecute = canManage && plan.status === 'APPROVED' && audit.status !== 'CLOSED' && audit.status !== 'CANCELLED'
  const inProgress = activity.status === 'IN_PROGRESS'
  const unresolvedAuditors = activity.auditors.filter((auditor) => auditor.independenceStatus === 'PENDING' || auditor.independenceStatus === 'CONFLICT')
  const mitigatedAuditors = activity.auditors.filter((auditor) => auditor.independenceStatus === 'MITIGATED')
  const missingAuditors = activity.auditors.length === 0

  useEffect(() => {
    if (!findingPickerOpen) return
    document.getElementById('audit-plan-findings-selector')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [findingPickerOpen])

  async function requestExecution(path: string, method: 'PATCH' | 'POST', body: Record<string, unknown>, notice: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const response = await api<{ plan: AuditPlan; warnings?: string[] }>(path, { method, body: JSON.stringify(body) })
      onUpdated(response.plan)
      response.warnings?.forEach(onNotice)
      onNotice(notice)
    } catch (requestError) {
      setError(errorMessage(requestError, 'No se pudo actualizar la ejecución.'))
    } finally {
      setBusy(false)
    }
  }

  async function startActivity() {
    await requestExecution(
      `/audits/${audit.id}/plan/activities/${activity.id}/execution/start`,
      'POST',
      {},
      'Ejecución iniciada.',
    )
  }

  async function saveExecution() {
    await requestExecution(
      `/audits/${audit.id}/plan/activities/${activity.id}/execution`,
      'PATCH',
      { executionResult: result || null, executionObservations: observations.trim() || null },
      'Ejecución actualizada.',
    )
  }

  async function completeActivity() {
    if (!result) {
      setError('Selecciona el resultado de la actividad antes de completarla.')
      return
    }
    const confirmed = await askConfirm({
      title: 'Completar actividad',
      message: `«${activity.title}» quedará completada y su resultado será parte de la trazabilidad de la auditoría.`,
      confirmLabel: 'Completar actividad',
    })
    if (!confirmed) return
    await requestExecution(
      `/audits/${audit.id}/plan/activities/${activity.id}/execution/complete`,
      'POST',
      { executionResult: result, executionObservations: observations.trim() || null },
      'Actividad completada.',
    )
  }

  async function cancelActivity() {
    const confirmed = await askConfirm({
      title: 'Cancelar ejecución',
      message: `«${activity.title}» quedará cancelada. La acción conserva el registro de la agenda.`,
      confirmLabel: 'Cancelar ejecución',
      variant: 'danger',
    })
    if (!confirmed) return
    await requestExecution(
      `/audits/${audit.id}/plan/activities/${activity.id}/execution/cancel`,
      'POST',
      { executionObservations: observations.trim() || null },
      'Ejecución cancelada.',
    )
  }

  async function replaceResources(resource: ResourceKey, ids: string[]) {
    if (busy || !inProgress || !canExecute) return
    setBusy(true)
    setError('')
    const endpoint = resource === 'checklistItems'
      ? 'checklist-items'
      : resource === 'evidenceFiles'
        ? 'evidence-files'
        : resource
    const field = resource === 'checklistItems'
      ? 'itemIds'
      : resource === 'evidences'
        ? 'evidenceIds'
        : resource === 'evidenceFiles'
          ? 'evidenceFileIds'
          : 'findingIds'
    try {
      const response = await api<{ plan: AuditPlan }>(`/audits/${audit.id}/plan/activities/${activity.id}/execution/${endpoint}`, {
        method: 'PUT',
        body: JSON.stringify({ [field]: ids }),
      })
       onUpdated(response.plan)
      onNotice(`${resourceLabels[resource]} actualizados.`)
    } catch (requestError) {
      setError(errorMessage(requestError, `No se pudieron actualizar ${resourceLabels[resource].toLowerCase()}.`))
    } finally {
      setBusy(false)
    }
  }

  function toggleResource(resource: ResourceKey, id: string) {
    const next = linkedIds[resource].includes(id)
      ? linkedIds[resource].filter((current) => current !== id)
      : [...linkedIds[resource], id]
    void replaceResources(resource, next)
  }

  return (
    <section className="audit-plan-execution" aria-label={`Ejecución de ${activity.title}`}>
      <div className="audit-plan-execution-heading">
        <div>
          <p className="detail-label">EJECUCIÓN Y TRAZABILIDAD</p>
          <strong>{execution?.actualStart ? `Iniciada el ${formatExecutionDate(execution.actualStart)}` : 'Aún no iniciada'}</strong>
          {execution?.actualEnd && <span> · Finalizada el {formatExecutionDate(execution.actualEnd)}</span>}
        </div>
        {canExecute && activity.status === 'PLANNED' && <button type="button" className="button primary small-button" onClick={() => void startActivity()} disabled={busy || missingAuditors || unresolvedAuditors.length > 0}>Iniciar ejecución</button>}
      </div>

      {canExecute && inProgress && (
        <div className="audit-plan-checklist-actions" aria-label="Acciones de la actividad">
          <div>
            <strong>Recursos oficiales</strong>
             <span>Registra preguntas y vincula hallazgos a esta actividad</span>
          </div>
          <div className="audit-plan-checklist-action-buttons">
            <button type="button" className="button secondary small-button" onClick={() => onCreateChecklistItem(activity)}>Añadir pregunta manual</button>
            <button type="button" className="button secondary small-button" onClick={() => onRequestChecklistProposals(activity)}>Solicitar preguntas a Checky</button>
            <button type="button" className="button secondary small-button" onClick={() => onCreateFinding(activity)}>Nuevo hallazgo</button>
            <button type="button" className="button secondary small-button" onClick={() => setFindingPickerOpen((current) => !current)} aria-expanded={findingPickerOpen} aria-controls="audit-plan-findings-selector">Vincular hallazgo existente</button>
          </div>
        </div>
      )}

      {error && <p className="form-error" role="alert">{error}</p>}
      {missingAuditors && <p className="audit-plan-execution-warning is-blocked" role="alert">No se puede iniciar esta actividad: asigna al menos un auditor activo en el equipo de la auditoría.</p>}
      {unresolvedAuditors.length > 0 && <p className="audit-plan-execution-warning is-blocked" role="alert">No se puede iniciar esta actividad: {unresolvedAuditors.length} integrante(s) tienen independencia pendiente o en conflicto.</p>}
      {mitigatedAuditors.length > 0 && <p className="audit-plan-execution-warning">Advertencia: la actividad incluye {mitigatedAuditors.length} integrante(s) con independencia Mitigada. Requiere revisión profesional.</p>}
      {activity.status === 'PLANNED' && !canExecute && <p className="audit-plan-execution-help">La ejecución estará disponible cuando el plan esté aprobado y el usuario tenga permisos de administración.</p>}
      {activity.status === 'CANCELLED' && <p className="audit-plan-execution-help">Esta actividad está cancelada y no admite nuevas operaciones.</p>}

      {(inProgress || activity.status === 'COMPLETED' || activity.status === 'CANCELLED') && (
        <>
          <div className="audit-plan-execution-fields">
            <label>Resultado
              <select value={result} onChange={(event) => setResult(event.target.value as AuditActivityExecutionResult | '')} disabled={!canExecute || !inProgress || busy}>
                <option value="">Pendiente</option>
                {(Object.keys(executionResultLabels) as AuditActivityExecutionResult[]).map((value) => <option key={value} value={value}>{executionResultLabels[value]}</option>)}
              </select>
            </label>
            <label>Observaciones de ejecución
              <textarea value={observations} onChange={(event) => setObservations(event.target.value)} maxLength={10000} rows={3} disabled={!canExecute || !inProgress || busy} placeholder="Registra hechos observados, alcance ejecutado o incidencias." />
            </label>
          </div>
          {canExecute && inProgress && <div className="audit-plan-activity-actions"><button type="button" className="button secondary small-button" onClick={() => void saveExecution()} disabled={busy}>{busy ? 'Guardando…' : 'Guardar avance'}</button><button type="button" className="button primary small-button" onClick={() => void completeActivity()} disabled={busy}>Completar</button><button type="button" className="button danger small-button" onClick={() => void cancelActivity()} disabled={busy}>Cancelar ejecución</button></div>}
            <ResourceLinks
              audit={audit}
              linkedIds={linkedIds}
              editable={canExecute && inProgress && !busy}
              findingPickerOpen={findingPickerOpen}
              onToggle={toggleResource}
              onOpenChecklistItem={onOpenChecklistItem}
              onOpenFinding={onOpenFinding}
              onOpenEvidence={onOpenEvidence}
            />
        </>
      )}
    </section>
  )
}

function ResourceLinks({ audit, linkedIds, editable, findingPickerOpen, onToggle, onOpenChecklistItem, onOpenFinding, onOpenEvidence }: { audit: Audit; linkedIds: ResourceIds; editable: boolean; findingPickerOpen: boolean; onToggle: (resource: ResourceKey, id: string) => void; onOpenChecklistItem: (itemId: string) => void; onOpenFinding: (findingId: string) => void; onOpenEvidence: (kind: 'url' | 'pdf', evidenceId: string) => void }) {
  return <ResourceLinksPanel audit={audit} linkedIds={linkedIds} editable={editable} findingPickerOpen={findingPickerOpen} onToggle={onToggle} onOpenChecklistItem={onOpenChecklistItem} onOpenFinding={onOpenFinding} onOpenEvidence={onOpenEvidence} />

}
