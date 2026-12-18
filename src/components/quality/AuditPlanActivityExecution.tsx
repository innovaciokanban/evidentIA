import { auditPlanActivityTypeLabels } from './audit-plan.model'
import { useEffect, useMemo, useState } from 'react'
import { api, ApiError } from '../../api'
import type { Audit, AuditChecklistItem, AuditPlan, AuditPlanActivity } from '../../types'
import { askConfirm } from '../ui/useConfirm'
import { checklistEvaluationResults, checklistItemContext, checklistResultLabels, findingDescriptionRepeatsTitle, findingStatusLabels, findingTypeLabels } from './quality.model'

type Props = {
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
  onCreateFinding: (activity: AuditPlanActivity, itemId?: string) => void
  onOpenChecklistFindings?: (itemId: string) => void
  onOpenFinding?: (findingId: string) => void
  onDirtyChange?: (dirty: boolean) => void
}

const err = (error: unknown, fallback: string): string => error instanceof ApiError ? error.message : fallback
const fmt = (value: string | null | undefined): string => value ? new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : 'Pendiente'

export function AuditPlanActivityExecution({ audit, plan, activity, canWrite, readOnly, onUpdated, onNotice, onCreateChecklistItem, onRequestChecklistProposals, onCreateFinding, onOpenChecklistFindings, onOpenFinding, onDirtyChange }: Props) {
  const execution = activity.execution
  const [busy, setBusy] = useState(false)
  const [evaluationSavingItemIds, setEvaluationSavingItemIds] = useState<Set<string>>(new Set())
  const [error, setError] = useState('')
  const [showFindingPicker, setShowFindingPicker] = useState(false)
  const [findingQuery, setFindingQuery] = useState('')
  const [showChecklistPicker, setShowChecklistPicker] = useState(false)
  const [checklistQuery, setChecklistQuery] = useState('')
  const [checklistOverrides, setChecklistOverrides] = useState<Record<string, Pick<AuditChecklistItem, 'result' | 'observations'>>>({})
  const [evaluationDrafts, setEvaluationDrafts] = useState<Record<string, { result: Exclude<AuditChecklistItem['result'], 'PENDING' | 'NOT_APPLICABLE'> | ''; observations: string }>>({})

  const canManage = canWrite && !readOnly
  const canExecute = canManage && plan.status === 'APPROVED' && audit.status !== 'CLOSED' && audit.status !== 'CANCELLED'
  const inProgress = activity.status === 'IN_PROGRESS'
  const unresolvedAuditors = activity.auditors.filter((a) => a.independenceStatus === 'PENDING' || a.independenceStatus === 'CONFLICT')
  const mitigatedAuditors = activity.auditors.filter((a) => a.independenceStatus === 'MITIGATED')
  const missingAuditors = activity.auditors.length === 0

  const linkedChecklistItems = useMemo(() => {
    const byId = new Map((audit.checklists ?? []).flatMap((c) => c.items).map((i) => [i.id, i]))
    return (activity.resources?.checklistItems ?? []).map((r) => byId.get(r.id) ?? ({ id: r.id, checklistId: r.checklistId, description: r.description, result: r.result, criteria: '', observations: '', required: true, position: 0 } as AuditChecklistItem))
  }, [audit.checklists, activity.resources?.checklistItems])
  const checklistItems = useMemo(() => linkedChecklistItems.map((item) => ({ ...item, ...checklistOverrides[item.id] })), [checklistOverrides, linkedChecklistItems])
  const evaluated = checklistItems.filter((i) => i.result && i.result !== 'PENDING').length
  const pending = checklistItems.length - evaluated
  const checklistProgress = checklistItems.length > 0 ? Math.round((evaluated / checklistItems.length) * 100) : 0

  const linkedFindingIds = (activity.resources?.findings ?? []).map((f) => f.id)
  const linkedFindings = (audit.findings ?? []).filter((f) => linkedFindingIds.includes(f.id))
  const findingSearch = findingQuery.trim().toLowerCase()
  const availableFindings = (audit.findings ?? []).filter((f) => !linkedFindingIds.includes(f.id) && (!findingSearch || f.title.toLowerCase().includes(findingSearch)))

  const linkedChecklistIds = (activity.resources?.checklistItems ?? []).map((i) => i.id)
  const allChecklistItems = useMemo(() => (audit.checklists ?? []).flatMap((c) => c.items), [audit.checklists])
  const checklistSearch = checklistQuery.trim().toLowerCase()
  const availableChecklistItems = allChecklistItems.filter((i) => !linkedChecklistIds.includes(i.id) && (!checklistSearch || i.description.toLowerCase().includes(checklistSearch)))

  useEffect(() => {
    setChecklistOverrides({})
    setEvaluationDrafts({})
    onDirtyChange?.(false)
  }, [activity.id, activity.updatedAt])

  async function run(path: string, method: 'PATCH' | 'POST' | 'PUT', body: Record<string, unknown>, notice: string) {
    if (busy) return
    setBusy(true); setError('')
    try {
      const response = await api<{ plan: AuditPlan; warnings?: string[] }>(path, { method, body: JSON.stringify(body) })
      onUpdated(response.plan); response.warnings?.forEach(onNotice); onDirtyChange?.(false); onNotice(notice)
    } catch (e) { setError(err(e, 'No se pudo actualizar la ejecución.')) }
    finally { setBusy(false) }
  }

  async function saveChecklistEvaluation(item: AuditChecklistItem): Promise<boolean> {
    const draft = evaluationDrafts[item.id] ?? {
      result: item.result === 'PENDING' || item.result === 'NOT_APPLICABLE' ? '' : item.result,
      observations: item.observations ?? '',
    }
    if (!draft.result) {
      setError('Selecciona un resultado para la pregunta antes de guardar.')
      return false
    }
    if (busy || evaluationSavingItemIds.has(item.id) || !canExecute || !inProgress) return false
    setEvaluationSavingItemIds((current) => new Set(current).add(item.id))
    setError('')
    onDirtyChange?.(true)
    try {
      const response = await api<{ item: AuditChecklistItem }>(`/audits/${audit.id}/checklists/${item.checklistId}/items/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ result: draft.result, observations: draft.observations.trim() || null }),
      })
      setChecklistOverrides((current) => ({ ...current, [item.id]: { result: response.item.result, observations: response.item.observations } }))
      setEvaluationDrafts((current) => { const next = { ...current }; delete next[item.id]; return next })
      onDirtyChange?.(Object.keys(evaluationDrafts).some((itemId) => itemId !== item.id))
      onNotice('Evaluación de la pregunta guardada.')
      return true
    } catch (requestError) {
      setError(err(requestError, 'No se pudo guardar la evaluación de la pregunta.'))
      return false
    } finally {
      setEvaluationSavingItemIds((current) => {
        const next = new Set(current)
        next.delete(item.id)
        return next
      })
    }
  }

  async function createFindingFromItem(item: AuditChecklistItem) {
    const draft = evaluationDrafts[item.id] ?? {
      result: item.result === 'PENDING' || item.result === 'NOT_APPLICABLE' ? '' : item.result,
      observations: item.observations ?? '',
    }
    if (draft.result !== 'NON_CONFORM') return
    const saved = await saveChecklistEvaluation(item)
    if (saved) onCreateFinding(activity, item.id)
  }

  async function toggleFinding(id: string) {
    if (busy || !inProgress || !canExecute) return
    const next = linkedFindingIds.includes(id) ? linkedFindingIds.filter((x) => x !== id) : [...linkedFindingIds, id]
    await run(`/audits/${audit.id}/plan/activities/${activity.id}/execution/findings`, 'PUT', { findingIds: next }, 'Hallazgos actualizados.')
  }
  async function toggleChecklistItem(id: string) {
    if (busy || !inProgress || !canExecute) return
    const next = linkedChecklistIds.includes(id) ? linkedChecklistIds.filter((x) => x !== id) : [...linkedChecklistIds, id]
    await run(`/audits/${audit.id}/plan/activities/${activity.id}/execution/checklist-items`, 'PUT', { itemIds: next }, 'Checklist actualizado.')
  }

  async function saveActivityProgress() {
    await run(`/audits/${audit.id}/plan/activities/${activity.id}/execution`, 'PATCH', {}, 'Avance de ejecución guardado.')
  }

  async function completeActivity() {
    const ok = await askConfirm({ title: 'Completar actividad', message: `“${auditPlanActivityTypeLabels[activity.type]}” quedará completada. Las evaluaciones del checklist conservarán su trazabilidad.`, confirmLabel: 'Completar actividad' })
    if (!ok) return
    await run(`/audits/${audit.id}/plan/activities/${activity.id}/execution/complete`, 'POST', {}, 'Actividad completada.')
  }
  async function cancelActivity() {
    const ok = await askConfirm({ title: 'Cancelar ejecución', message: `“${auditPlanActivityTypeLabels[activity.type]}” quedará cancelada. La acción conserva el registro de la agenda.`, confirmLabel: 'Cancelar ejecución', variant: 'danger' })
    if (!ok) return
    await run(`/audits/${audit.id}/plan/activities/${activity.id}/execution/cancel`, 'POST', {}, 'Ejecución cancelada.')
  }

  return (
    <section className="audit-plan-execution audit-exec-redesign" aria-label={`Ejecución de ${auditPlanActivityTypeLabels[activity.type]}`}>
      <div className="audit-plan-execution-heading audit-exec-top">
        <div className="audit-exec-top-meta">
          <span className={`audit-exec-state-pill is-${activity.status.toLowerCase()}`}>{activity.status === 'IN_PROGRESS' ? 'En curso' : activity.status === 'COMPLETED' ? 'Completada' : activity.status === 'CANCELLED' ? 'Cancelada' : 'Planificada'}</span>
          <span className="audit-exec-meta-text">{execution?.actualStart ? `Inicio: ${fmt(execution.actualStart)}` : 'Aún no iniciada'}{execution?.actualEnd ? ` · Fin: ${fmt(execution.actualEnd)}` : ''}</span>
        </div>
        {canExecute && activity.status === 'PLANNED' && <button type="button" className="button primary small-button" onClick={() => void run(`/audits/${audit.id}/plan/activities/${activity.id}/execution/start`, 'POST', {}, 'Ejecución iniciada.')} disabled={busy || missingAuditors || unresolvedAuditors.length > 0}>Iniciar ejecución</button>}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {missingAuditors && <p className="audit-plan-execution-warning is-blocked" role="alert">No se puede iniciar: asigna al menos un auditor activo en el equipo de la auditoría.</p>}
      {unresolvedAuditors.length > 0 && <p className="audit-plan-execution-warning is-blocked" role="alert">No se puede iniciar: {unresolvedAuditors.length} integrante(s) con independencia pendiente o en conflicto.</p>}
      {mitigatedAuditors.length > 0 && <p className="audit-plan-execution-warning">Advertencia: {mitigatedAuditors.length} integrante(s) con independencia Mitigada. Requiere revisión profesional.</p>}
      {activity.status === 'PLANNED' && !canExecute && <p className="audit-plan-execution-help">La ejecución estará disponible cuando el plan esté aprobado y tengas permisos de administración.</p>}
      {activity.status === 'CANCELLED' && <p className="audit-plan-execution-help">Esta actividad está cancelada y no admite nuevas operaciones.</p>}

      {(inProgress || activity.status === 'COMPLETED' || activity.status === 'CANCELLED') && <>
        <div className="audit-exec-section">
          <div className="audit-exec-section-head audit-checklist-section-head">
            <div className="audit-exec-heading-with-icon">
              <span className="audit-exec-heading-icon is-checklist" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><rect x="5" y="4" width="14" height="16" rx="2" /><path d="m8.5 9 1.5 1.5L13 7.5M8.5 14h7M8.5 17h5" /></svg></span>
              <div>
                <h4 className="audit-exec-section-title">Checklist de la actividad</h4>
              <p className="audit-exec-section-sub">Preguntas vinculadas a esta actividad. Evalúalas y documenta el resultado desde aquí.</p>
              </div>
            </div>
            {canExecute && inProgress && <div className="audit-exec-section-actions">
              <button type="button" className="button secondary small-button" onClick={() => onCreateChecklistItem(activity)}>Añadir pregunta manual</button>
              <button type="button" className="button primary small-button" onClick={() => onRequestChecklistProposals(activity)}>Generar preguntas con Checky</button>
              <button type="button" className="text-button" onClick={() => setShowChecklistPicker((v) => !v)} aria-expanded={showChecklistPicker}>{showChecklistPicker ? 'Ocultar vínculo' : 'Vincular existente'}</button>
            </div>}
          </div>
          <div className="audit-exec-counters" aria-label="Contadores del checklist">
            <span className="audit-exec-counter"><strong>{checklistItems.length}</strong> totales</span>
            <span className="audit-exec-counter is-ok"><strong>{evaluated}</strong> evaluadas</span>
            <span className="audit-exec-counter is-pending"><strong>{pending}</strong> pendientes</span>
          </div>
          <div className="audit-checklist-progress" aria-label={`Progreso del checklist: ${checklistProgress}%`}>
            <div className="audit-checklist-progress-label"><span>Avance de evaluación</span><strong>{checklistProgress}%</strong></div>
            <span className="audit-checklist-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={checklistProgress}><i style={{ width: `${checklistProgress}%` }} /></span>
          </div>
          {checklistItems.length === 0 ? (
            <div className="audit-exec-empty"><div className="audit-exec-empty-icon" aria-hidden="true">✓</div><strong>Sin preguntas vinculadas</strong><p>Añade una pregunta manual o genera sugerencias con Checky para comenzar la verificación de esta actividad.</p></div>
           ) : (
            <div className="audit-checklist-grid">
              {checklistItems.map((item, index) => {
                const context = checklistItemContext(item.criteria ?? '')
                const evaluation = evaluationDrafts[item.id] ?? { result: item.result === 'PENDING' || item.result === 'NOT_APPLICABLE' ? '' : item.result, observations: item.observations ?? '' }
                const displayResult = evaluation.result || item.result || 'PENDING'
                const itemFindingCount = audit.findings.filter((finding) => finding.itemId === item.id).length
                const itemSaving = evaluationSavingItemIds.has(item.id)
                return <article key={item.id} className={`audit-checklist-card${displayResult === 'NON_CONFORM' ? ' is-nonconform' : ''}`}>
                    <div className="audit-checklist-card-heading">
                      <span className="audit-checklist-card-number" aria-label={`Pregunta ${index + 1}`}>{String(index + 1).padStart(2, '0')}</span>
                      <div className="audit-checklist-card-body">
                        <div className="audit-checklist-card-header">
                          <span className="audit-checklist-card-label">Pregunta de verificación</span>
                          <span className={`quality-result-badge ${displayResult.toLowerCase()}`}>{checklistResultLabels[displayResult]}</span>
                        </div>
                        <strong className="audit-checklist-card-question">{item.description}</strong>
                        <div className="audit-checklist-card-context">
                          <span><small>Criterio</small><b>{context.verification !== 'No especificado' ? context.verification : 'Sin criterio'}</b></span>
                          <span><small>Dimensión</small><b>{context.dimension !== 'No especificada' ? context.dimension : 'Sin dimensión'}</b></span>
                          <span><small>Fuente documental</small><b>{context.source !== 'No especificada' ? context.source : 'No especificada'}</b></span>
                        </div>
                      </div>
                    </div>
                    <div className="audit-checklist-evaluation-fields">
                      <label>Resultado de la pregunta<select value={evaluation.result} onChange={(event) => { setEvaluationDrafts((current) => ({ ...current, [item.id]: { ...evaluation, result: event.target.value as typeof evaluation.result } })); onDirtyChange?.(true) }} disabled={!canExecute || !inProgress || busy || itemSaving} aria-label={`Resultado de ${item.description.slice(0, 40)}`}>
                        <option value="">Selecciona un resultado</option>
                        {checklistEvaluationResults.map((value) => <option key={value} value={value}>{checklistResultLabels[value]}</option>)}
                      </select></label>
                      <label>Observaciones de ejecución<textarea value={evaluation.observations} onChange={(event) => { setEvaluationDrafts((current) => ({ ...current, [item.id]: { ...evaluation, observations: event.target.value } })); onDirtyChange?.(true) }} maxLength={2000} rows={3} disabled={!canExecute || !inProgress || busy || itemSaving} placeholder="Registra observaciones de ejecución para esta pregunta." /></label>
                      {canExecute && inProgress && evaluation.result === 'NON_CONFORM' && <div className="audit-checklist-nonconform-block" role="note">
                        <div><strong>No conformidad detectada</strong><span>Registra el hallazgo asociado después de guardar esta evaluación.</span></div>
                        <button type="button" className="button secondary small-button audit-checklist-new-finding" onClick={() => void createFindingFromItem(item)} disabled={busy || itemSaving}>Nuevo hallazgo</button>
                      </div>}
                    </div>
                    <div className="audit-checklist-card-actions">
                      {onOpenChecklistFindings && <button type="button" className="text-button audit-checklist-view-findings" onClick={() => onOpenChecklistFindings(item.id)}>Ver hallazgos{itemFindingCount > 0 ? ` (${itemFindingCount})` : ''}</button>}
                      {canExecute && inProgress && <button type="button" className="button primary small-button" onClick={() => void saveChecklistEvaluation(item)} disabled={busy || itemSaving}>{itemSaving ? 'Guardando…' : 'Guardar evaluación'}</button>}
                      {canExecute && inProgress && <button type="button" className="text-button audit-checklist-unlink" onClick={() => void toggleChecklistItem(item.id)} disabled={busy || itemSaving}>Desvincular</button>}
                    </div>
                </article>
              })}
            </div>
          )}
          {showChecklistPicker && canExecute && inProgress && (
            <div className="audit-exec-picker">
              <label className="audit-plan-resource-search"><span aria-hidden="true">⌕</span><input type="search" value={checklistQuery} onChange={(e) => setChecklistQuery(e.target.value)} placeholder="Buscar pregunta existente…" aria-label="Buscar pregunta" /></label>
              <div className="audit-exec-list is-compact">
                {availableChecklistItems.length === 0 ? <p className="audit-exec-picker-empty">No hay preguntas disponibles para vincular.</p> : availableChecklistItems.map((i) => (
                  <div key={i.id} className="audit-exec-card is-compact">
                    <div className="audit-exec-card-main"><div className="audit-exec-card-copy"><strong>{i.description}</strong><span className="audit-exec-card-meta">{checklistResultLabels[i.result ?? 'PENDING']}{i.criteria ? ` · ${checklistItemContext(i.criteria).dimension}` : ''}</span></div></div>
                    <button type="button" className="button secondary small-button" onClick={() => void toggleChecklistItem(i.id)} disabled={busy}>Vincular</button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="audit-exec-section">
          <div className="audit-exec-section-head audit-findings-section-head">
            <div className="audit-findings-heading">
              <span className="audit-findings-heading-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M7 3.5h7l3 3V20.5H7z" /><path d="M14 3.5v4h4M9.5 11h5M9.5 14h5M9.5 17h3" /></svg></span>
              <div>
                <h4 className="audit-exec-section-title">Hallazgos de la actividad <span className="audit-findings-count" aria-label={`${linkedFindings.length} hallazgos`}>{linkedFindings.length}</span></h4>
              <p className="audit-exec-section-sub">Hallazgos vinculados a esta actividad. Abre el expediente para gestionar corrección, causa y acciones.</p>
              </div>
            </div>
             {canExecute && inProgress && <div className="audit-exec-section-actions">
               <button type="button" className="text-button" onClick={() => setShowFindingPicker((v) => !v)} aria-expanded={showFindingPicker}>{showFindingPicker ? 'Ocultar vínculo' : 'Vincular existente'}</button>
            </div>}
          </div>
          {linkedFindings.length === 0 ? (
             <div className="audit-findings-empty"><span className="audit-findings-empty-icon" aria-hidden="true">!</span><div><strong>Sin hallazgos vinculados</strong><p>Evalúa una pregunta como No conforme para registrar el hallazgo desde su tarjeta, o vincula uno histórico.</p></div></div>
          ) : (
            <div className="audit-findings-grid">
              {linkedFindings.map((finding) => (
                <AuditPlanFindingCard key={finding.id} finding={finding} onOpenFinding={onOpenFinding} canUnlink={canExecute && inProgress} busy={busy} onUnlink={() => void toggleFinding(finding.id)} />
              ))}
            </div>
          )}
          {showFindingPicker && canExecute && inProgress && (
            <div className="audit-exec-picker">
              <label className="audit-plan-resource-search"><span aria-hidden="true">⌕</span><input type="search" value={findingQuery} onChange={(e) => setFindingQuery(e.target.value)} placeholder="Buscar hallazgo existente…" aria-label="Buscar hallazgo" /></label>
              <div className="audit-exec-list is-compact">
                {availableFindings.length === 0 ? <p className="audit-exec-picker-empty">No hay hallazgos disponibles para vincular.</p> : availableFindings.map((f) => (
                  <div key={f.id} className="audit-exec-card is-compact">
                    <div className="audit-exec-card-main"><div className="audit-exec-card-copy"><strong>{f.title}</strong><span className="audit-exec-card-meta">{findingTypeLabels[f.type]} · {findingStatusLabels[f.status]}</span></div></div>
                    <button type="button" className="button secondary small-button" onClick={() => void toggleFinding(f.id)} disabled={busy}>Vincular</button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {canExecute && inProgress && <div className="audit-exec-action-bar" aria-label="Acciones de ejecución">
          <button type="button" className="button secondary small-button" onClick={() => void saveActivityProgress()} disabled={busy}>{busy ? 'Guardando…' : 'Guardar avance'}</button>
          <button type="button" className="button primary small-button" onClick={() => void completeActivity()} disabled={busy}>Completar actividad</button>
          <button type="button" className="button danger small-button" onClick={() => void cancelActivity()} disabled={busy}>Cancelar ejecución</button>
        </div>}
      </>}
    </section>
  )
}

export function AuditPlanFindingCard({ finding, onOpenFinding, canUnlink = false, busy = false, onUnlink }: {
  finding: Audit['findings'][number]
  onOpenFinding?: (findingId: string) => void
  canUnlink?: boolean
  busy?: boolean
  onUnlink?: () => void
}) {
  const code = `H-${finding.id.slice(-6).toUpperCase()}`
  const hasDistinctDescription = !findingDescriptionRepeatsTitle(finding.title, finding.description)
  return <article className={`audit-plan-finding-card finding-type-${finding.type.toLowerCase()}`}>
    <div className="audit-plan-finding-card-body">
      <header className="audit-plan-finding-card-header">
        <span className="audit-plan-finding-code">{code}</span>
        <div className="audit-plan-finding-badges"><span className={`quality-finding-badge type ${finding.type.toLowerCase()}`}>{findingTypeLabels[finding.type]}</span><span className={`quality-finding-badge status ${finding.status.toLowerCase()}`}>{findingStatusLabels[finding.status]}</span></div>
      </header>
      <div className="audit-plan-finding-copy">
        <h5>{finding.title}</h5>
        {hasDistinctDescription && <p className="audit-plan-finding-description">{finding.description}</p>}
      </div>
      <div className="audit-plan-finding-responsible"><span className="audit-plan-finding-responsible-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><circle cx="12" cy="8" r="3" /><path d="M5.5 20c.7-3.4 2.8-5.2 6.5-5.2s5.8 1.8 6.5 5.2" /></svg></span><span><small>Responsable</small><strong>{finding.responsible?.name ?? 'Sin asignar'}</strong></span></div>
    </div>
    <footer className="audit-plan-finding-card-footer">
      {onOpenFinding && <button type="button" className="audit-plan-finding-open" onClick={() => onOpenFinding(finding.id)}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3.5 7.5h6l1.7 2h9.3v10h-17z" /><path d="M3.5 7.5v-2h6l1.7 2" /></svg><span>Ver expediente</span></button>}
      {canUnlink && onUnlink && <button type="button" className="audit-plan-finding-unlink" onClick={onUnlink} disabled={busy}>Desvincular</button>}
    </footer>
  </article>
}
