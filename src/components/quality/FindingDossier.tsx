import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api, ApiError } from '../../api'
import type { AuditEvent, AuditFinding, AuditImmediateCorrection, AuditImmediateCorrectionStatus } from '../../types'
import { activeUserOptions, userOptionLabel } from '../../user-status'
import { askConfirm } from '../ui/useConfirm'
import { formatAuditCalendarDate, formatAuditDateTime } from './audit-history.model'
import { cancellationDetailsFromHistory, immediateCorrectionPresentation, type ImmediateCorrectionCancellationDetail } from './finding-dossier.model'
import { findingSeverityLabels, findingStatusLabels, findingTypeLabels, type QualityUser } from './quality.model'
import { RootCauseAnalysisPanel } from './RootCauseAnalysisPanel'
import { CorrectiveActionManagementPanel } from './CorrectiveActionManagementPanel'
import { EfficacyVerificationPanel } from './EfficacyVerificationPanel'
import { CheckyFindingSuggestionsPanel } from './CheckyFindingSuggestionsPanel'

const immediateCorrectionStatusLabels: Record<AuditImmediateCorrectionStatus, string> = {
  OPEN: 'Abierta',
  IN_PROGRESS: 'En curso',
  COMPLETED: 'Completada',
  CANCELLED: 'Cancelada',
}

const immediateCorrectionStatusClass = (status: AuditImmediateCorrectionStatus) => status.toLowerCase().replace('_', '-')

type CorrectionDraft = {
  description: string
  consequencesIdentified: string
  responsibleId: string
  plannedDate: string
  observations: string
}

const emptyCorrectionDraft: CorrectionDraft = {
  description: '',
  consequencesIdentified: '',
  responsibleId: '',
  plannedDate: '',
  observations: '',
}

const dateInputValue = (value: string | null): string => value ? value.slice(0, 10) : ''

const correctionDraftFrom = (correction: AuditImmediateCorrection): CorrectionDraft => ({
  description: correction.description,
  consequencesIdentified: correction.consequencesIdentified ?? '',
  responsibleId: correction.responsible?.id ?? '',
  plannedDate: dateInputValue(correction.plannedDate),
  observations: correction.observations ?? '',
})

type FindingDossierStage = 'identificacion' | 'correccion' | 'causa' | 'acciones' | 'eficacia'

const findingDossierStages: Array<{ id: FindingDossierStage; label: string }> = [
  { id: 'identificacion', label: 'Identificación' },
  { id: 'correccion', label: 'Corrección inmediata' },
  { id: 'causa', label: 'Causa raíz' },
  { id: 'acciones', label: 'Acciones correctivas' },
  { id: 'eficacia', label: 'Verificación y eficacia' },
]

const primaryFormSelectors: Partial<Record<FindingDossierStage, string>> = {
  correccion: '.finding-correction-form',
  causa: '.root-cause-editor, .five-why-editor, .root-cause-decision',
  acciones: '.corrective-action-form',
  eficacia: '.efficacy-plan-form, .efficacy-progress-form, .efficacy-criterion-form',
}

export type FindingDossierStageState = 'completed' | 'current' | 'blocked' | 'not-applicable'

export type FindingDossierStageProgress = {
  id: FindingDossierStage
  state: FindingDossierStageState
  detail: string
}

export function nextFindingDossierStageAfterSave(progress: FindingDossierStageProgress[], savedStage: FindingDossierStage): FindingDossierStage | null {
  const savedIndex = progress.findIndex((stage) => stage.id === savedStage)
  if (savedIndex < 0) return null
  const saved = progress[savedIndex]
  if (saved.state !== 'completed' && saved.state !== 'not-applicable') return null
  return progress.slice(savedIndex + 1).find((stage) => stage.state !== 'blocked')?.id ?? null
}

const stageStateLabels: Record<FindingDossierStageState, string> = {
  completed: 'Completada',
  current: 'En curso',
  blocked: 'Bloqueada',
  'not-applicable': 'No aplica',
}

export function deriveFindingDossierProgress({ finding, corrections, rootCauseConfirmed }: {
  finding: AuditFinding
  corrections: AuditImmediateCorrection[] | null
  rootCauseConfirmed: number | null
}): FindingDossierStageProgress[] {
  const actions = finding.actions ?? []
  const evaluations = finding.efficacyEvaluations ?? []
  const hasDescription = finding.description.trim().length > 0
  const hasCorrection = corrections !== null && corrections.some((correction) => correction.status !== 'CANCELLED')
  const hasRootCause = (rootCauseConfirmed ?? 0) > 0
  const actionsClosed = actions.length > 0 && actions.every((action) => action.status === 'COMPLETED' || action.status === 'CANCELLED')
  const efficacyNotApplicable = actionsClosed && actions.every((action) => action.status === 'CANCELLED')
  const efficacyClosed = evaluations.length > 0 && evaluations.every((evaluation) => evaluation.status === 'COMPLETED' || evaluation.status === 'CANCELLED')
  const verificationNotApplicable = efficacyNotApplicable && finding.status === 'VERIFIED'
  const verificationComplete = (efficacyClosed || verificationNotApplicable) && finding.status === 'VERIFIED'
  const criteria: Array<{ complete: boolean; notApplicable?: boolean; detail: string }> = [
    { complete: hasDescription, detail: hasDescription ? 'Descripción del hallazgo registrada.' : 'Registra la descripción del hallazgo.' },
    { complete: hasCorrection, detail: hasCorrection ? 'Existe una corrección inmediata no cancelada.' : corrections === null ? 'Cargando correcciones inmediatas.' : 'Registra una corrección inmediata.' },
    { complete: hasRootCause, detail: hasRootCause ? 'Existe al menos una causa confirmada.' : 'Confirma al menos una causa raíz.' },
    { complete: actionsClosed, detail: actions.length === 0 ? 'Registra al menos una acción correctiva.' : actionsClosed ? 'Las acciones registradas tienen estado terminal.' : 'Completa o cancela las acciones registradas.' },
    { complete: verificationComplete, notApplicable: verificationNotApplicable, detail: finding.status !== 'VERIFIED' ? 'La verificación oficial sigue pendiente.' : verificationNotApplicable ? 'No hay una acción completada que requiera evaluación.' : evaluations.length === 0 ? 'Planifica una evaluación para una acción completada.' : !efficacyClosed ? 'Finaliza todas las evaluaciones de eficacia.' : 'La eficacia y la verificación oficial están completas.' },
  ]
  const firstPending = criteria.findIndex((criterion) => !criterion.complete && !criterion.notApplicable)
  return findingDossierStages.map((stage, index) => {
    const criterion = criteria[index]
    const state: FindingDossierStageState = criterion.notApplicable
      ? 'not-applicable'
      : criterion.complete
        ? 'completed'
        : index === firstPending
          ? 'current'
          : 'blocked'
    return { id: stage.id, state, detail: criterion.detail }
  })
}

function requestMessage(requestError: unknown, fallback: string): string {
  return requestError instanceof ApiError ? requestError.message : fallback
}

export function correctionPayload(draft: CorrectionDraft) {
  return {
    description: draft.description.trim(),
    consequencesIdentified: draft.consequencesIdentified.trim() || null,
    responsibleId: draft.responsibleId || null,
    plannedDate: draft.plannedDate ? `${draft.plannedDate}T00:00:00.000Z` : null,
    observations: draft.observations.trim() || null,
  }
}

export function ImmediateCorrectionsPanel({ auditId, finding, users, canWrite, onChanged, onError, onNotice, cancellationDetails, onCorrectionsLoaded, onDirtyChange, onStageSaved }: {
  auditId: string
  finding: AuditFinding
  users: QualityUser[]
  canWrite: boolean
  onChanged: () => Promise<void> | void
  onError: (message: string) => void
  onNotice: (message: string) => void
  cancellationDetails?: Record<string, ImmediateCorrectionCancellationDetail>
  onCorrectionsLoaded?: (corrections: AuditImmediateCorrection[]) => void
  onDirtyChange?: (dirty: boolean) => void
  onStageSaved?: (completed: boolean) => void
}) {
  const [corrections, setCorrections] = useState<AuditImmediateCorrection[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<AuditImmediateCorrection | null>(null)
  const [draft, setDraft] = useState<CorrectionDraft>(emptyCorrectionDraft)
  const [transitionFor, setTransitionFor] = useState<{ correction: AuditImmediateCorrection; target: Exclude<AuditImmediateCorrectionStatus, 'OPEN'> } | null>(null)
  const [transitionNote, setTransitionNote] = useState('')

  const readonly = !canWrite || finding.status === 'VERIFIED'
  const correctionUsers = activeUserOptions(users, corrections.flatMap((correction) => correction.responsible ? [{ ...correction.responsible, companyId: null }] : []))

  useEffect(() => {
    onDirtyChange?.(editorOpen || transitionFor !== null)
  }, [editorOpen, transitionFor, onDirtyChange])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoading(true)
      setError('')
      try {
        const result = await api<{ corrections: AuditImmediateCorrection[] }>(`/audits/${auditId}/findings/${finding.id}/corrections`)
        if (!cancelled) {
          setCorrections(result.corrections)
          onCorrectionsLoaded?.(result.corrections)
        }
      } catch (requestError) {
        if (!cancelled) {
          const message = requestMessage(requestError, 'No se pudieron cargar las correcciones inmediatas.')
          setError(message)
          onError(message)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [auditId, finding.id, onCorrectionsLoaded, onError])

  function startCreate() {
    setEditorOpen(true)
    setEditing(null)
    setDraft(emptyCorrectionDraft)
    setError('')
  }

  function startEdit(correction: AuditImmediateCorrection) {
    setEditorOpen(true)
    setEditing(correction)
    setDraft(correctionDraftFrom(correction))
    setTransitionFor(null)
    setError('')
  }

  function closeEditor() {
    setEditorOpen(false)
    setEditing(null)
    setDraft(emptyCorrectionDraft)
  }

  async function saveCorrection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || readonly) return
    setSaving(true)
    setError('')
    try {
      const payload = correctionPayload(draft)
      const result = editing
        ? await api<{ correction: AuditImmediateCorrection }>(`/audits/${auditId}/findings/${finding.id}/corrections/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) })
        : await api<{ correction: AuditImmediateCorrection }>(`/audits/${auditId}/findings/${finding.id}/corrections`, { method: 'POST', body: JSON.stringify(payload) })
       const nextCorrections = editing ? corrections.map((item) => item.id === result.correction.id ? result.correction : item) : [...corrections, result.correction]
       setCorrections(nextCorrections)
       onCorrectionsLoaded?.(nextCorrections)
       closeEditor()
       await onChanged()
       onStageSaved?.(nextCorrections.some((item) => item.status !== 'CANCELLED'))
       onNotice(editing ? 'Corrección inmediata actualizada.' : 'Corrección inmediata registrada.')
    } catch (requestError) {
      const message = requestMessage(requestError, 'No se pudo guardar la corrección inmediata.')
      setError(message)
      onError(message)
    } finally {
      setSaving(false)
    }
  }

  async function changeStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!transitionFor || saving || readonly) return
    const { correction, target } = transitionFor
    if (target === 'IN_PROGRESS') {
      const confirmed = await askConfirm({ title: 'Iniciar corrección', message: `«${correction.description}» pasará a «En curso».`, confirmLabel: 'Iniciar' })
      if (!confirmed) return
    }
    const note = transitionNote.trim()
    if ((target === 'COMPLETED' || target === 'CANCELLED') && note.length < 1) {
      setError(target === 'COMPLETED' ? 'Registra las observaciones de ejecución.' : 'Registra la justificación de cancelación.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const action = target === 'IN_PROGRESS' ? 'start' : target === 'COMPLETED' ? 'complete' : 'cancel'
      const body = target === 'COMPLETED' ? { observations: note } : target === 'CANCELLED' ? { justification: note } : {}
      const result = await api<{ correction: AuditImmediateCorrection }>(`/audits/${auditId}/findings/${finding.id}/corrections/${correction.id}/${action}`, { method: 'POST', body: JSON.stringify(body) })
       const nextCorrections = corrections.map((item) => item.id === result.correction.id ? result.correction : item)
       setCorrections(nextCorrections)
       onCorrectionsLoaded?.(nextCorrections)
       setTransitionFor(null)
       setTransitionNote('')
       await onChanged()
       onStageSaved?.(nextCorrections.some((item) => item.status !== 'CANCELLED'))
       onNotice(`Corrección inmediata ${immediateCorrectionStatusLabels[target].toLowerCase()}.`)
    } catch (requestError) {
      const message = requestMessage(requestError, 'No se pudo cambiar el estado de la corrección inmediata.')
      setError(message)
      onError(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="finding-dossier-corrections" aria-labelledby="immediate-corrections-title">
      <div className="finding-dossier-section-heading">
        <div>
          <p className="detail-label">CONTENCIÓN Y RESPUESTA</p>
          <h3 id="immediate-corrections-title">Correcciones inmediatas</h3>
        </div>
        {!readonly && !editorOpen && <button type="button" className="button primary small-button" onClick={startCreate}>+ Registrar corrección</button>}
      </div>
      {finding.status === 'VERIFIED' && <p className="finding-dossier-lock" role="note">Este hallazgo está verificado. Las correcciones inmediatas quedan en solo lectura.</p>}
      {error && <div className="form-error" role="alert">{error}</div>}
      {editorOpen && (
        <form id="finding-dossier-correction-form" className="finding-correction-form" onSubmit={saveCorrection}>
          <div className="finding-dossier-form-title"><strong>{editing ? 'Editar corrección inmediata' : 'Nueva corrección inmediata'}</strong><span>Documenta la respuesta aplicada y las consecuencias observadas. Las medidas de contención y su tratamiento históricos permanecen en los registros existentes.</span></div>
          <label className="finding-correction-wide finding-correction-description">Descripción de la corrección<textarea value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} minLength={1} maxLength={5000} required autoFocus rows={5} /></label>
          <label className="finding-correction-wide finding-correction-consequences">Consecuencias identificadas<textarea value={draft.consequencesIdentified} onChange={(event) => setDraft((current) => ({ ...current, consequencesIdentified: event.target.value }))} maxLength={5000} rows={4} /></label>
          <label>Responsable<select value={draft.responsibleId} onChange={(event) => setDraft((current) => ({ ...current, responsibleId: event.target.value }))}><option value="">Sin asignar</option>{correctionUsers.map((user) => <option key={user.id} value={user.id}>{userOptionLabel(user)}</option>)}</select></label>
          <label>Fecha prevista<input type="date" value={draft.plannedDate} onChange={(event) => setDraft((current) => ({ ...current, plannedDate: event.target.value }))} /></label>
          <label className="finding-correction-wide">Observaciones<textarea value={draft.observations} onChange={(event) => setDraft((current) => ({ ...current, observations: event.target.value }))} maxLength={5000} rows={3} /></label>
          <div className="procedure-form-actions finding-correction-wide"><button type="submit" className="button primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar corrección'}</button><button type="button" className="button secondary" onClick={closeEditor} disabled={saving}>Cancelar</button></div>
        </form>
      )}
      {loading ? <div className="inline-loading"><span className="loader" />Cargando correcciones...</div> : corrections.length === 0 && !editing ? (
         <div className="finding-dossier-empty"><strong>No hay correcciones inmediatas registradas.</strong><span>Usa este espacio para documentar la respuesta aplicada y las consecuencias observadas.</span></div>
      ) : (
        <div className="finding-correction-list">
          {corrections.map((correction) => (
            <article className="finding-correction-card" key={correction.id}>
              <header className="finding-correction-card-header"><div><span className={`finding-correction-status ${immediateCorrectionStatusClass(correction.status)}`}>{immediateCorrectionStatusLabels[correction.status]}</span><h4>{correction.description}</h4></div><time dateTime={correction.updatedAt}>Actualizada {formatAuditDateTime(correction.updatedAt)}</time></header>
              <div className="finding-correction-meta"><span><strong>Responsable</strong>{correction.responsible?.name ?? 'Sin asignar'}</span><span><strong>Fecha prevista</strong>{formatAuditCalendarDate(correction.plannedDate)}</span>{correction.executedAt && <span><strong>Ejecutada</strong>{formatAuditDateTime(correction.executedAt)}</span>}</div>
              <div className="finding-correction-details"><div><span>Medidas de contención</span><p>{immediateCorrectionPresentation(correction, cancellationDetails?.[correction.id]).containmentMeasures}</p></div><div><span>Consecuencias identificadas</span><p>{immediateCorrectionPresentation(correction, cancellationDetails?.[correction.id]).consequencesIdentified}</p></div><div><span>Tratamiento de consecuencias</span><p>{immediateCorrectionPresentation(correction, cancellationDetails?.[correction.id]).consequencesTreatment}</p></div><div><span>Observaciones</span><p>{immediateCorrectionPresentation(correction, cancellationDetails?.[correction.id]).observations}</p></div>{immediateCorrectionPresentation(correction, cancellationDetails?.[correction.id]).cancellationJustification && <div className="finding-correction-cancellation finding-correction-wide"><span>Justificación de cancelación</span><p>{immediateCorrectionPresentation(correction, cancellationDetails?.[correction.id]).cancellationJustification}</p></div>}</div>
              {!readonly && correction.status !== 'COMPLETED' && correction.status !== 'CANCELLED' && !editorOpen && (
                <div className="finding-correction-actions"><button type="button" className="button secondary small-button" onClick={() => startEdit(correction)}>Editar</button>{correction.status === 'OPEN' && <button type="button" className="button secondary small-button" onClick={() => { setTransitionFor({ correction, target: 'IN_PROGRESS' }); setTransitionNote('') }}>Iniciar</button>}{correction.status === 'IN_PROGRESS' && <button type="button" className="button primary small-button" onClick={() => { setTransitionFor({ correction, target: 'COMPLETED' }); setTransitionNote('') }}>Completar</button>}<button type="button" className="button danger small-button" onClick={() => { setTransitionFor({ correction, target: 'CANCELLED' }); setTransitionNote('') }}>Cancelar</button></div>
              )}
              {transitionFor?.correction.id === correction.id && (
                <form className="finding-correction-transition" onSubmit={changeStatus}>
                  {transitionFor.target === 'IN_PROGRESS' ? <p>Confirma el inicio de esta corrección.</p> : <label>{transitionFor.target === 'COMPLETED' ? 'Observaciones de ejecución' : 'Justificación de cancelación'}<textarea value={transitionNote} onChange={(event) => setTransitionNote(event.target.value)} maxLength={5000} minLength={1} rows={3} required autoFocus /></label>}
                  <div className="finding-correction-actions"><button type="submit" className="button primary small-button" disabled={saving}>{saving ? 'Procesando…' : transitionFor.target === 'CANCELLED' ? 'Confirmar cancelación' : transitionFor.target === 'COMPLETED' ? 'Confirmar finalización' : 'Confirmar inicio'}</button><button type="button" className="button secondary small-button" onClick={() => setTransitionFor(null)} disabled={saving}>Volver</button></div>
                </form>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

const ticketStatusLabels: Record<string, string> = {
  OPEN: 'Abierto',
  IN_PROGRESS: 'En curso',
  RESOLVED: 'Resuelto',
  CLOSED: 'Cerrado',
}

const releasedTicketStatuses = new Set(['RESOLVED', 'CLOSED'])

function FindingLinkedTicketsSummary({ actions, onOpenTicket }: { actions: AuditFinding['actions']; onOpenTicket?: (ticketId: string) => void }) {
  const linkedActions = (actions ?? []).filter((action) => action.ticket)
  const releasedActions = linkedActions.filter((action) => releasedTicketStatuses.has(action.ticket!.status))
  const pendingCount = linkedActions.length - releasedActions.length

  return <section className="finding-ticket-summary" aria-labelledby="finding-ticket-summary-title">
    <div className="finding-ticket-summary-header">
      <div><p className="detail-label">SEGUIMIENTO OPERATIVO</p><h3 id="finding-ticket-summary-title">Tickets vinculados al hallazgo</h3><p className="muted">El estado se toma del ticket asociado a cada acción correctiva. Liberar un ticket no confirma la eficacia ni cierra el hallazgo.</p></div>
      <div className="finding-ticket-summary-metrics" role="status"><span><strong>{linkedActions.length}</strong> vinculados</span><span><strong>{releasedActions.length}</strong> liberados</span><span className={pendingCount > 0 ? 'attention' : ''}><strong>{pendingCount}</strong> pendientes</span></div>
    </div>
    {releasedActions.length === 0 ? <p className="finding-ticket-summary-empty">Todavía no hay tickets liberados para este hallazgo.</p> : <div className="finding-ticket-card-list">
      {releasedActions.map((action) => {
        const ticket = action.ticket!
        const finalDate = action.completedAt ?? ticket.updatedAt
        return <article className="finding-ticket-card" key={ticket.id}>
          <header><div><span className="finding-ticket-code">#{ticket.id.slice(-6).toUpperCase()}</span><h4>{ticket.title}</h4></div><span className={`finding-ticket-status ${ticket.status.toLowerCase()}`}>{ticketStatusLabels[ticket.status] ?? ticket.status}</span></header>
          <p className="finding-ticket-description">{ticket.description}</p>
          <div className="finding-ticket-meta"><span><strong>Responsable</strong>{ticket.assignedTo?.name ?? action.responsible?.name ?? 'Sin asignar'}</span><span><strong>Fecha de finalización</strong>{formatAuditCalendarDate(finalDate)}</span><span><strong>Resultado de ejecución</strong>{action.observations ?? 'Sin resultado registrado.'}</span></div>
          {onOpenTicket && <button type="button" className="text-button" onClick={() => onOpenTicket(ticket.id)}>Ver ticket</button>}
        </article>
      })}
    </div>}
  </section>
}

export function FindingDossier({ auditId, finding, users, canWrite, onClose, onChanged, onError, onNotice, onOpenTicket }: {
  auditId: string
  finding: AuditFinding
  users: QualityUser[]
  canWrite: boolean
  onClose: () => void
  onChanged: () => Promise<void> | void
  onError: (message: string) => void
  onNotice: (message: string) => void
  onOpenTicket?: (ticketId: string) => void
  onGoToAction?: (actionId: string) => void
}) {
  const [cancellationDetails, setCancellationDetails] = useState<Record<string, ImmediateCorrectionCancellationDetail>>({})
  const [corrections, setCorrections] = useState<AuditImmediateCorrection[] | null>(null)
  const [openNewActionForEfficacyId, setOpenNewActionForEfficacyId] = useState<string | null>(null)
  const [activeStage, setActiveStage] = useState<FindingDossierStage>('identificacion')
  const [rootCauseSummary, setRootCauseSummary] = useState<{ analyses: number; confirmed: number } | null>(null)
  const [dirtyStages, setDirtyStages] = useState<Partial<Record<FindingDossierStage, boolean>>>({})
  const [pendingAdvance, setPendingAdvance] = useState<FindingDossierStage | null>(null)

  const setStageDirty = (stage: FindingDossierStage, dirty: boolean) => {
    setDirtyStages((current) => current[stage] === dirty ? current : { ...current, [stage]: dirty })
  }
  const hasUnsavedChanges = Object.values(dirtyStages).some(Boolean)

  async function closeDossier() {
    if (hasUnsavedChanges) {
      const confirmed = await askConfirm({ title: 'Cambios sin guardar', message: 'Hay cambios abiertos en el expediente. Si cierras ahora, se perderán.', confirmLabel: 'Cerrar sin guardar', variant: 'danger' })
      if (!confirmed) return
    }
    onClose()
  }

  async function goToStage(stage: FindingDossierStage) {
    const progress = deriveFindingDossierProgress({ finding, corrections, rootCauseConfirmed: rootCauseSummary?.confirmed ?? null })
    const target = progress.find((item) => item.id === stage)
    if (target?.state === 'blocked') {
      onNotice(`Completa primero la etapa anterior: ${target.detail}`)
      return
    }
    if (hasUnsavedChanges && stage !== activeStage) {
      const confirmed = await askConfirm({ title: 'Cambios sin guardar', message: 'Hay cambios abiertos en el expediente. Si cambias de etapa, se perderán.', confirmLabel: 'Cambiar sin guardar', variant: 'danger' })
      if (!confirmed) return
    }
    setActiveStage(stage)
  }

  async function saveAndContinue() {
    const progress = deriveFindingDossierProgress({ finding, corrections, rootCauseConfirmed: rootCauseSummary?.confirmed ?? null })
    const currentIndex = findingDossierStages.findIndex((stage) => stage.id === activeStage)
    const current = progress[currentIndex]
    const primaryFormSelector = primaryFormSelectors[activeStage]
    const primaryForm = primaryFormSelector ? document.querySelector(primaryFormSelector) as HTMLFormElement | null : null
    if (primaryForm) {
      if (!primaryForm.reportValidity()) {
        const invalidFields = Array.from(primaryForm.querySelectorAll<HTMLElement>(':invalid')).map((field) => field.closest('label')?.textContent?.trim() || field.getAttribute('name') || 'campo requerido')
        onNotice(`Completa los campos obligatorios: ${[...new Set(invalidFields)].join(', ')}.`)
        return
      }
      primaryForm.requestSubmit()
      return
    }
    if (dirtyStages[activeStage]) {
      onNotice('Guarda primero los cambios abiertos en esta etapa.')
      return
    }
    const next = nextFindingDossierStageAfterSave(progress, activeStage)
    if (current?.state !== 'completed' && current?.state !== 'not-applicable') {
      onNotice(current?.detail ?? 'Completa los requisitos de esta etapa.')
      return
    }
    if (!next) return
    await Promise.resolve(onChanged())
    setPendingAdvance(activeStage)
  }

  useEffect(() => {
    if (!pendingAdvance) return
    const progress = deriveFindingDossierProgress({ finding, corrections, rootCauseConfirmed: rootCauseSummary?.confirmed ?? null })
    const next = nextFindingDossierStageAfterSave(progress, pendingAdvance)
    if (!next) return
    setPendingAdvance(null)
    setActiveStage(next)
  }, [pendingAdvance, finding, corrections, rootCauseSummary])

  useEffect(() => {
      const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') void closeDossier() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [hasUnsavedChanges, onClose])

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedChanges) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [hasUnsavedChanges])

  useEffect(() => {
    let cancelled = false
    setCorrections(null)
    void (async () => {
      try {
        const result = await api<{ events: AuditEvent[] }>(`/audits/${auditId}/history?pageSize=50`)
        if (!cancelled) setCancellationDetails(cancellationDetailsFromHistory(result.events))
      } catch {
        // El expediente conserva la presentación existente si el historial no está disponible.
      }
    })()
    return () => { cancelled = true }
  }, [auditId, finding.id])

  const actions = finding.actions ?? []
  const openActions = actions.filter((action) => action.status !== 'COMPLETED' && action.status !== 'CANCELLED').length
  const evidenceCount = actions.reduce((count, action) => count + (action.evidences?.length ?? 0) + (action.evidenceFiles?.filter((file) => file.storageState === 'READY').length ?? 0), 0)
  const efficacyEvaluations = finding.efficacyEvaluations ?? []
  const completedEfficacy = efficacyEvaluations.filter((evaluation) => evaluation.status === 'COMPLETED').length
  const stageProgress = deriveFindingDossierProgress({ finding, corrections, rootCauseConfirmed: rootCauseSummary?.confirmed ?? null })
  const recommendedStage = stageProgress.find((stage) => stage.state === 'current')?.id ?? 'eficacia'
  const recommendedStageLabel = findingDossierStages.find((stage) => stage.id === recommendedStage)?.label ?? 'Siguiente etapa'

  return (
    <div className="drawer-backdrop centered-backdrop finding-dossier-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) void closeDossier() }}>
      <aside className="drawer centered-modal finding-dossier" role="dialog" aria-modal="true" aria-labelledby="finding-dossier-title" onMouseDown={(event) => event.stopPropagation()}>
        <header className="finding-dossier-header">
          <div className="finding-dossier-title"><p className="eyebrow">EXPEDIENTE DEL HALLAZGO</p><h2 id="finding-dossier-title">{finding.title}</h2><div className="quality-finding-badges"><span className={`quality-finding-type ${finding.type.toLowerCase()}`}>{findingTypeLabels[finding.type]}</span><span className={`quality-finding-badge severity ${finding.severity.toLowerCase()}`}>{findingSeverityLabels[finding.severity]}</span><span className={`quality-finding-badge status ${finding.status.toLowerCase()}`}>{findingStatusLabels[finding.status]}</span></div><div className="finding-dossier-header-meta"><span><small>Responsable</small><strong>{finding.responsible?.name ?? 'Sin asignar'}</strong></span><span><small>Plazo</small><strong>{finding.dueDate ? formatAuditCalendarDate(finding.dueDate) : 'Sin fecha'}</strong></span><span><small>Proceso</small><strong>{finding.process?.code ?? 'Sin proceso'}</strong></span></div></div>
           <button type="button" className="icon-button" aria-label="Cerrar expediente" onClick={() => void closeDossier()}>×</button>
        </header>
        <section className="finding-dossier-indicators" aria-label="Indicadores del hallazgo">
          <div><strong>{rootCauseSummary?.confirmed ?? '—'}</strong><span>Causas confirmadas</span></div>
          <div className={openActions > 0 ? 'attention' : ''}><strong>{actions.length}</strong><span>Acciones registradas</span></div>
          <div><strong>{evidenceCount}</strong><span>Evidencias objetivas</span></div>
          <div className={efficacyEvaluations.length > completedEfficacy ? 'attention' : ''}><strong>{completedEfficacy}/{efficacyEvaluations.length}</strong><span>Eficacias verificadas</span></div>
        </section>
        <nav className="finding-dossier-route" role="tablist" aria-label="Etapas del tratamiento del hallazgo">
           {findingDossierStages.map((stage, index) => {
             const progress = stageProgress[index]
             return <button type="button" role="tab" key={stage.id} aria-selected={activeStage === stage.id} aria-disabled={progress.state === 'blocked'} className={`finding-dossier-route-step ${progress.state}${activeStage === stage.id ? ' active' : ''}`} onClick={() => void goToStage(stage.id)} disabled={progress.state === 'blocked'}><span>{progress.state === 'completed' ? '✓' : index + 1}</span><strong>{stage.label}</strong><small>{stageStateLabels[progress.state]}</small></button>
           })}
         </nav>
         <div className="finding-dossier-recommendation" role="status"><div><p className="detail-label">Siguiente acción sugerida</p><strong>{recommendedStageLabel}</strong><span>{finding.status === 'VERIFIED' ? 'El hallazgo está verificado; conserva la trazabilidad y revisa su historial.' : stageProgress.find((stage) => stage.state === 'current')?.detail ?? (openActions > 0 ? `${openActions} acción(es) permanecen abiertas.` : 'Continúa el tratamiento documentado según la información disponible.')}</span></div><button type="button" className="button secondary small-button" onClick={() => void goToStage(recommendedStage)}>Abrir etapa</button></div>
        <div className="finding-dossier-stage-content">
          <section className="finding-dossier-stage" hidden={activeStage !== 'identificacion'} aria-labelledby="finding-stage-identificacion">
            <div className="finding-dossier-stage-heading"><div><p className="detail-label">ETAPA 1</p><h3 id="finding-stage-identificacion">Identificación</h3></div></div>
            <section className="finding-dossier-summary"><p className="detail-label">DESCRIPCIÓN Y EVIDENCIA OBJETIVA</p><p>{finding.description}</p><div className="finding-dossier-origin"><div><span>Criterio</span><strong>{finding.item?.description ?? 'Sin criterio vinculado'}</strong></div><div><span>Proceso</span><strong>{finding.process ? `${finding.process.code} · ${finding.process.name}` : 'Sin proceso vinculado'}</strong></div><div><span>Responsable</span><strong>{finding.responsible?.name ?? 'Sin asignar'}</strong></div></div></section>
          </section>
           <section className="finding-dossier-stage" hidden={activeStage !== 'correccion'} aria-labelledby="finding-stage-correccion"><div className="finding-dossier-stage-heading"><div><p className="detail-label">ETAPA 2</p><h3 id="finding-stage-correccion">Corrección inmediata</h3></div></div><ImmediateCorrectionsPanel auditId={auditId} finding={finding} users={users} canWrite={canWrite} onChanged={onChanged} onError={onError} onNotice={onNotice} cancellationDetails={cancellationDetails} onCorrectionsLoaded={setCorrections} onDirtyChange={(dirty) => setStageDirty('correccion', dirty)} onStageSaved={(completed) => { if (completed) setPendingAdvance('correccion') }} /></section>
           <section className="finding-dossier-stage" hidden={activeStage !== 'causa'} aria-labelledby="finding-stage-causa"><div className="finding-dossier-stage-heading"><div><p className="detail-label">ETAPA 3</p><h3 id="finding-stage-causa">Causa raíz</h3></div></div><CheckyFindingSuggestionsPanel auditId={auditId} finding={finding} canWrite={canWrite} onChanged={onChanged} onError={onError} onNotice={onNotice} /><RootCauseAnalysisPanel auditId={auditId} finding={finding} users={users} canWrite={canWrite} onChanged={onChanged} onError={onError} onNotice={onNotice} onDirtyChange={(dirty) => setStageDirty('causa', dirty)} onStageSaved={(completed) => { if (completed) setPendingAdvance('causa') }} onProgressChanged={setRootCauseSummary} /></section>
           <section className="finding-dossier-stage" hidden={activeStage !== 'acciones'} aria-labelledby="finding-stage-acciones"><div className="finding-dossier-stage-heading"><div><p className="detail-label">ETAPA 4</p><h3 id="finding-stage-acciones">Acciones correctivas</h3></div></div><CorrectiveActionManagementPanel auditId={auditId} finding={finding} actions={actions} users={users} canWrite={canWrite} onChanged={onChanged} onError={onError} onNotice={onNotice} onOpenTicket={onOpenTicket} openNewActionForEfficacyId={openNewActionForEfficacyId} onNewActionRequestHandled={() => setOpenNewActionForEfficacyId(null)} onDirtyChange={(dirty) => setStageDirty('acciones', dirty)} onStageSaved={(completed) => { if (completed) setPendingAdvance('acciones') }} /></section>
            <section className="finding-dossier-stage" hidden={activeStage !== 'eficacia'} aria-labelledby="finding-stage-eficacia"><div className="finding-dossier-stage-heading"><div><p className="detail-label">ETAPA 5</p><h3 id="finding-stage-eficacia">Verificación y eficacia</h3></div></div><FindingLinkedTicketsSummary actions={actions} onOpenTicket={onOpenTicket} /><div className="finding-verification-summary"><div><span>Estado oficial</span><strong className={`status-${finding.status.toLowerCase()}`}>{findingStatusLabels[finding.status]}</strong></div><div><span>Verificado por</span><strong>{finding.verifiedBy?.name ?? 'Pendiente de verificación'}</strong></div><div><span>Fecha de verificación</span><strong>{finding.verifiedAt ? formatAuditCalendarDate(finding.verifiedAt) : 'Pendiente'}</strong></div><div className="finding-verification-wide"><span>Resolución</span><p>{finding.resolution ?? 'No se ha registrado una resolución final.'}</p></div></div><EfficacyVerificationPanel auditId={auditId} finding={finding} users={users} canWrite={canWrite} onChanged={onChanged} onError={onError} onNotice={onNotice} onRequestTreatment={(evaluationId) => setOpenNewActionForEfficacyId(evaluationId)} onDirtyChange={(dirty) => setStageDirty('eficacia', dirty)} onStageSaved={(completed) => { if (completed) setPendingAdvance('eficacia') }} /></section>
         </div>
         <footer className="finding-dossier-stage-footer">
           <button type="button" className="button secondary small-button" onClick={() => { const index = findingDossierStages.findIndex((stage) => stage.id === activeStage); if (index > 0) void goToStage(findingDossierStages[index - 1].id) }} disabled={activeStage === 'identificacion'}>Anterior</button>
            {activeStage === 'eficacia' ? <button type="button" className="button primary small-button" onClick={() => void closeDossier()}>Cerrar expediente</button> : <button type="button" className="button primary small-button" onClick={() => void saveAndContinue()}>Guardar y continuar</button>}
         </footer>
       </aside>
    </div>
  )
}
