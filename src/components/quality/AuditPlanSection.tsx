import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { api, ApiError } from '../../api'
import type { Audit, AuditPlan, AuditPlanActivity, AuditPlanApproval, AuditPlanApprovalPerson, AuditPlanResponse, AuditTeamMember, AuditTeamResponse, Process } from '../../types'
import { askConfirm } from '../ui/useConfirm'
import {
  activityDraftFromActivity,
  activityNotesWithoutCustomProcess,
  activeActivities,
  auditPlanActivityStatusLabels,
  auditPlanActivityTypeLabels,
  auditPlanMethodologyOptions,
  auditPlanSamplingMethodOptions,
  auditPlanStatusLabels,
  emptyAuditPlanActivityDraft,
  emptyAuditPlanDraft,
  independenceSummary,
  independenceSummaryLabel,
  customProcessFromNotes,
  otherProcessOption,
  serializeActivityLocation,
  serializeActivityNotes,
  toIsoDateTime,
  validateActivityDraft,
  type AuditPlanActivityDraft,
  type AuditPlanDraft,
} from './audit-plan.model'
import {
  auditTeamRoleLabels,
  independenceStatusClass,
  independenceStatusLabels,
} from './audit-team.model'
import { friendlyPlanError } from './audit-plan-errors'
import { formatAuditPlannedPeriod, type QualityUser } from './quality.model'
import { ActivityAuditorSummary, ActivityEditorWithAuditors } from './AuditPlanActivityAssignment'
import { AuditPlanActivityExecution, AuditPlanFindingCard } from './AuditPlanActivityExecution'
import { FileCheckIcon, InfoIcon, SendIcon } from '../processes/ProcessIcons'

const dateFormatter = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium' })
const timeFormatter = new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit' })

const formatDate = (value: string | null | undefined): string => value ? dateFormatter.format(new Date(value)) : '—'
const formatTime = (value: string): string => timeFormatter.format(new Date(value))
const errorMessage = (error: unknown, fallback: string): string => error instanceof ApiError ? error.message : fallback
const sameIdSet = (left: string[], right: string[]): boolean => left.length === right.length && left.every((id) => right.includes(id))

type AuditPlanSectionProps = {
  audit: Audit
  users: QualityUser[]
  processes: Process[]
  canWrite: boolean
  currentUserId?: string
  readOnly: boolean
  onNotice: (message: string) => void
  onNavigationChanged?: () => void
  onOpenChecklistItem: (itemId: string) => void
  onCreateChecklistItem: (activity: AuditPlanActivity, onLinked?: (plan: AuditPlan) => void) => void
  onRequestChecklistProposals: (activity: AuditPlanActivity, onLinked?: (plan: AuditPlan) => void) => void
  onCreateFinding: (activity: AuditPlanActivity, itemId?: string) => void
  onOpenChecklistFindings: (itemId: string) => void
  onOpenFinding: (findingId: string) => void
}

export function AuditPlanSection({ audit, users, processes, canWrite, currentUserId, readOnly, onNotice, onNavigationChanged, onOpenChecklistItem, onCreateChecklistItem, onRequestChecklistProposals, onCreateFinding, onOpenChecklistFindings, onOpenFinding }: AuditPlanSectionProps) {
  const [plan, setPlan] = useState<AuditPlan | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [planError, setPlanError] = useState('')
  const [teamError, setTeamError] = useState('')
  const [members, setMembers] = useState<AuditTeamMember[]>([])
  const [teamLoading, setTeamLoading] = useState(true)
  const [planEditorOpen, setPlanEditorOpen] = useState(false)
  const [planDraft, setPlanDraft] = useState<AuditPlanDraft>(emptyAuditPlanDraft)
  const [planSaving, setPlanSaving] = useState(false)
  const [statusSaving, setStatusSaving] = useState(false)
  const [approvalCandidates, setApprovalCandidates] = useState<AuditPlanApprovalPerson[]>([])
  const [approvalModalOpen, setApprovalModalOpen] = useState(false)
  const [approvalCandidateId, setApprovalCandidateId] = useState('')
  const [approvalComment, setApprovalComment] = useState('')
  const [approvalCandidatesLoading, setApprovalCandidatesLoading] = useState(false)
  const [approvalSaving, setApprovalSaving] = useState(false)
  const [approvalError, setApprovalError] = useState('')
  const [decisionModalOpen, setDecisionModalOpen] = useState(false)
  const [decisionComment, setDecisionComment] = useState('')
  const [decisionSaving, setDecisionSaving] = useState(false)
  const approvalRequestTriggerRef = useRef<HTMLButtonElement>(null)
  const [activityEditor, setActivityEditor] = useState<AuditPlanActivity | 'new' | null>(null)
  const [activityDraft, setActivityDraft] = useState<AuditPlanActivityDraft>(emptyAuditPlanActivityDraft)
  const [activitySaving, setActivitySaving] = useState(false)
  const [activityError, setActivityError] = useState('')
  const [expandedActivityId, setExpandedActivityId] = useState<string | null>(null)
  const [dirtyExecutionIds, setDirtyExecutionIds] = useState<Set<string>>(new Set())

  const loadPlan = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const result = await api<AuditPlanResponse>(`/audits/${audit.id}/plan`)
      setPlan(result.plan)
    } catch (error) {
      setLoadError(errorMessage(error, 'No pudimos cargar el plan de auditoría.'))
    } finally {
      setLoading(false)
    }
  }, [audit.id])

  const loadTeam = useCallback(async () => {
    setTeamLoading(true)
    setTeamError('')
    try {
      const result = await api<AuditTeamResponse>(`/audits/${audit.id}/team`)
      setMembers(result.members)
    } catch (error) {
      setTeamError(errorMessage(error, 'No pudimos cargar el control de independencia.'))
    } finally {
      setTeamLoading(false)
    }
  }, [audit.id])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPlan()
      void loadTeam()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadPlan, loadTeam])

  const canManage = canWrite && !readOnly
  const pendingApproval = plan?.approvalRequests?.find((approval) => approval.status === 'PENDING') ?? null
  const canEditPlan = canManage && plan?.status === 'DRAFT' && !pendingApproval
  const canDecideApproval = Boolean(canManage && currentUserId && pendingApproval && pendingApproval.approver.id === currentUserId && pendingApproval.approver.isActive !== false)
  const relatedProcessIds = useMemo(() => new Set([audit.processId, ...(audit.relatedProcesses ?? []).map((process) => process.id)]), [audit.processId, audit.relatedProcesses])
  const processOptions = useMemo(() => processes.filter((process) => relatedProcessIds.has(process.id)), [processes, relatedProcessIds])
  const responsibleUsers = useMemo(() => users.filter((user) => user.companyId === audit.companyId && user.isActive !== false), [audit.companyId, users])
  const activeTeamMembers = useMemo(() => members.filter((member) => member.isActive && !member.removedAt), [members])
  const agenda = useMemo(() => activeActivities(plan?.activities ?? []), [plan?.activities])
  const retiredActivities = (plan?.activities ?? []).filter((activity) => activity.status === 'CANCELLED')
  const summary = useMemo(() => independenceSummary(members), [members])
  const completedActivities = agenda.filter((activity) => activity.status === 'COMPLETED').length
  const agendaProgress = agenda.length > 0 ? Math.round((completedActivities / agenda.length) * 100) : 0
  const completion = plan?.completion ?? plan?.completionSummary ?? null
  const linkedFindingIds = useMemo(() => new Set(agenda.flatMap((activity) => (activity.resources?.findings ?? []).map((finding) => finding.id))), [agenda])
  const unlinkedFindings = useMemo(() => audit.findings.filter((finding) => !linkedFindingIds.has(finding.id)), [audit.findings, linkedFindingIds])

  function updatePlan(nextPlan: AuditPlan) {
    setPlan(nextPlan)
    onNavigationChanged?.()
  }

  function openPlanEditor() {
    setPlanError('')
    setPlanDraft(plan ? {
      methodology: plan.methodology,
      samplingMethod: plan.samplingMethod ?? '',
      resources: plan.resources ?? '',
      notes: plan.notes ?? '',
    } : emptyAuditPlanDraft)
    setPlanEditorOpen(true)
  }

  async function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (planSaving) return
    if (planDraft.methodology.trim().length < 1) {
      setPlanError('La metodología es obligatoria.')
      return
    }
    setPlanSaving(true)
    setPlanError('')
    const payload = {
      methodology: planDraft.methodology.trim(),
      samplingMethod: planDraft.samplingMethod.trim() || null,
      resources: planDraft.resources.trim() || null,
      notes: planDraft.notes.trim() || null,
    }
    try {
      const result = await api<{ plan: AuditPlan }>(`/audits/${audit.id}/plan`, {
        method: plan ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      })
      setPlan(result.plan)
      setPlanEditorOpen(false)
      onNavigationChanged?.()
      onNotice(plan ? 'Plan de auditoría actualizado.' : 'Plan de auditoría creado.')
    } catch (error) {
      setPlanError(friendlyPlanError(error, 'No se pudo guardar el plan de auditoría.'))
    } finally {
      setPlanSaving(false)
    }
  }

  async function changePlanStatus(status: 'CANCELLED') {
    if (!plan || statusSaving || !canManage) return
    if (status === 'CANCELLED') {
      const confirmed = await askConfirm({
        title: 'Cancelar plan de auditoría',
        message: `El plan de «${audit.title}» quedará cancelado y no podrá continuar su flujo.`,
        confirmLabel: 'Cancelar plan',
        variant: 'danger',
      })
      if (!confirmed) return
    }
    setStatusSaving(true)
    setPlanError('')
    try {
      const result = await api<{ plan: AuditPlan }>(`/audits/${audit.id}/plan/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      })
      setPlan(result.plan)
      onNavigationChanged?.()
      onNotice(`Plan de auditoría: ${auditPlanStatusLabels[status]}.`)
    } catch (error) {
      setPlanError(friendlyPlanError(error, 'No se pudo cambiar el estado del plan.'))
    } finally {
      setStatusSaving(false)
    }
  }

  async function openApprovalRequestModal() {
    if (!plan || approvalSaving || !canManage) return
    setApprovalError('')
    setApprovalCandidateId('')
    setApprovalComment('')
    setApprovalModalOpen(true)
    setApprovalCandidatesLoading(true)
    try {
      const result = await api<{ candidates: AuditPlanApprovalPerson[] }>(`/audits/${audit.id}/plan/approval-candidates`)
      setApprovalCandidates(result.candidates)
    } catch (error) {
      setApprovalError(errorMessage(error, 'No se pudieron cargar los aprobadores autorizados.'))
    } finally {
      setApprovalCandidatesLoading(false)
    }
  }

  async function submitApprovalRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!plan || approvalSaving || !approvalCandidateId) {
      if (!approvalCandidateId) setApprovalError('Selecciona un aprobador autorizado.')
      return
    }
    setApprovalSaving(true)
    setApprovalError('')
    try {
      const result = await api<{ plan: AuditPlan }>(`/audits/${audit.id}/plan/approval-requests`, {
        method: 'POST',
        body: JSON.stringify({ approverId: approvalCandidateId, requestComment: approvalComment.trim() || null }),
      })
      setPlan(result.plan)
      setApprovalModalOpen(false)
      window.requestAnimationFrame(() => approvalRequestTriggerRef.current?.focus())
      onNavigationChanged?.()
      onNotice('Solicitud de aprobación enviada.')
    } catch (error) {
      setApprovalError(errorMessage(error, 'No se pudo enviar la solicitud de aprobación.'))
    } finally {
      setApprovalSaving(false)
    }
  }

  const closeApprovalRequestModal = useCallback(() => {
    if (approvalSaving) return
    setApprovalModalOpen(false)
    window.requestAnimationFrame(() => approvalRequestTriggerRef.current?.focus())
  }, [approvalSaving])

  async function approvePlan() {
    if (!pendingApproval || !canDecideApproval || decisionSaving) return
    const confirmed = await askConfirm({ title: 'Aprobar plan de auditoría', message: 'El plan quedará aprobado y habilitará el Checklist. La agenda quedará protegida contra edición.', confirmLabel: 'Aprobar plan' })
    if (!confirmed) return
    setDecisionSaving(true)
    setPlanError('')
    try {
      const result = await api<{ plan: AuditPlan }>(`/audit-plan-approvals/${pendingApproval.id}/decision`, { method: 'POST', body: JSON.stringify({ decision: 'APPROVED' }) })
      setPlan(result.plan)
      onNavigationChanged?.()
      onNotice('Plan de auditoría aprobado. El Checklist ya está disponible.')
    } catch (error) {
      setPlanError(errorMessage(error, 'No se pudo aprobar el plan de auditoría.'))
    } finally {
      setDecisionSaving(false)
    }
  }

  async function submitReturnDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!pendingApproval || !canDecideApproval || decisionSaving) return
    const comment = decisionComment.trim()
    if (comment.length < 3) {
      setPlanError('Indica el motivo de la devolución para que el equipo pueda ajustar el plan.')
      return
    }
    setDecisionSaving(true)
    setPlanError('')
    try {
      const result = await api<{ plan: AuditPlan }>(`/audit-plan-approvals/${pendingApproval.id}/decision`, { method: 'POST', body: JSON.stringify({ decision: 'RETURNED', resolutionComment: comment }) })
      setPlan(result.plan)
      setDecisionModalOpen(false)
      setDecisionComment('')
      onNavigationChanged?.()
      onNotice('Plan devuelto para ajustes.')
    } catch (error) {
      setPlanError(errorMessage(error, 'No se pudo devolver el plan para ajustes.'))
    } finally {
      setDecisionSaving(false)
    }
  }

  function openNewActivity() {
    setActivityError('')
    setActivityDraft(emptyAuditPlanActivityDraft)
    setActivityEditor('new')
  }

  function openExistingActivity(activity: AuditPlanActivity) {
    setActivityError('')
    setActivityDraft(activityDraftFromActivity(activity))
    setActivityEditor(activity)
  }

  async function saveActivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!plan || activitySaving) return
    const validationError = validateActivityDraft(activityDraft)
    if (validationError) {
      setActivityError(validationError)
      return
    }
    setActivitySaving(true)
    setActivityError('')
    const editing = activityEditor && activityEditor !== 'new' ? activityEditor : null
    const previousAuditorIds = editing?.auditors.map((auditor) => auditor.teamMemberId) ?? []
    const auditorsChanged = !sameIdSet(previousAuditorIds, activityDraft.auditorIds)
    const existingActivityIds = new Set(plan.activities.map((activity) => activity.id))
    const payload = {
      type: activityDraft.type,
      description: activityDraft.description.trim() || null,
      scheduledStart: toIsoDateTime(activityDraft.scheduledStart),
      scheduledEnd: toIsoDateTime(activityDraft.scheduledEnd),
      location: serializeActivityLocation(activityDraft),
      responsibleId: activityDraft.responsibleId || null,
      processId: activityDraft.processId === otherProcessOption ? null : activityDraft.processId || null,
      notes: serializeActivityNotes(activityDraft),
    }
    try {
      const result = await api<{ plan: AuditPlan }>(
        editing ? `/audits/${audit.id}/plan/activities/${editing.id}` : `/audits/${audit.id}/plan/activities`,
        { method: editing ? 'PATCH' : 'POST', body: JSON.stringify(payload) },
      )
      setPlan(result.plan)
      const savedActivity = editing ?? result.plan.activities.find((activity) => !existingActivityIds.has(activity.id))
      if (auditorsChanged && savedActivity) {
        try {
          const assignmentResult = await api<{ plan: AuditPlan }>(`/audits/${audit.id}/plan/activities/${savedActivity.id}/auditors`, {
            method: 'PUT',
            body: JSON.stringify({ auditTeamMemberIds: activityDraft.auditorIds }),
          })
            setPlan(assignmentResult.plan)
        } catch (error) {
          setActivityEditor(savedActivity)
          setActivityError(`La actividad se guardó, pero no se pudieron actualizar sus auditores. ${friendlyPlanError(error, 'Revisa la asignación e inténtalo de nuevo.')}`)
          return
        }
      } else if (!savedActivity) {
        setActivityError('La actividad se guardó, pero no pudimos identificarla para actualizar sus auditores.')
        return
      }
      setActivityEditor(null)
      onNavigationChanged?.()
      onNotice(editing ? 'Actividad y auditores actualizados.' : 'Actividad y auditores añadidos a la agenda.')
    } catch (error) {
      setActivityError(friendlyPlanError(error, 'No se pudo guardar la actividad.'))
    } finally {
      setActivitySaving(false)
    }
  }

  async function removeActivity(activity: AuditPlanActivity) {
    if (activitySaving) return
    const confirmed = await askConfirm({
      title: 'Retirar actividad',
      message: `Se retirará ${auditPlanActivityTypeLabels[activity.type]} de la agenda. La acción conserva la trazabilidad del plan.`,
      confirmLabel: 'Retirar actividad',
      variant: 'danger',
    })
    if (!confirmed) return
    setActivitySaving(true)
    setPlanError('')
    try {
      await api<void>(`/audits/${audit.id}/plan/activities/${activity.id}`, { method: 'DELETE' })
      await loadPlan()
      onNavigationChanged?.()
      onNotice('Actividad retirada de la agenda.')
    } catch (error) {
      setPlanError(friendlyPlanError(error, 'No se pudo retirar la actividad.'))
    } finally {
      setActivitySaving(false)
    }
  }

  async function toggleActivityExecution(activityId: string) {
    if (expandedActivityId === activityId) {
      if (dirtyExecutionIds.has(activityId) && !(await askConfirm({
        title: 'Cerrar ejecución sin guardar',
        message: 'Hay cambios de ejecución sin guardar. Si cierras esta actividad se perderán.',
        confirmLabel: 'Cerrar sin guardar',
        variant: 'danger',
      }))) return
      setExpandedActivityId(null)
      return
    }
    if (expandedActivityId && dirtyExecutionIds.has(expandedActivityId) && !(await askConfirm({
      title: 'Cambiar de actividad',
      message: 'La actividad abierta tiene cambios de ejecución sin guardar. Si continúas se perderán.',
      confirmLabel: 'Cambiar sin guardar',
      variant: 'danger',
    }))) return
    setExpandedActivityId(activityId)
  }

  return (
    <div className="audit-plan-workspace">
      {loading ? <div className="audit-plan-state"><span className="loader" />Cargando plan de auditoría…</div> : loadError ? (
        <div className="audit-plan-state audit-plan-state-error" role="alert"><p>{loadError}</p><button type="button" className="button secondary" onClick={() => void loadPlan()}>Reintentar</button></div>
      ) : !plan ? (
        <>
          <section className="panel audit-plan-empty" aria-labelledby="audit-plan-empty-title">
            <span className="audit-plan-empty-mark" aria-hidden="true">◇</span>
            <p className="detail-label">PLANIFICACIÓN CONTROLADA</p>
            <h2 id="audit-plan-empty-title">Aún no hay un plan de auditoría</h2>
            <p>Define la metodología y la agenda sin duplicar el objetivo, alcance, criterios ni fechas de la auditoría.</p>
            {canManage && <button type="button" className="button primary" onClick={openPlanEditor}>Crear plan</button>}
            {!canManage && <span className="muted">Tu usuario tiene permisos de consulta.</span>}
          </section>
           {planEditorOpen && canManage && <PlanEditorModal draft={planDraft} saving={planSaving} error={planError} editing={false} onChange={setPlanDraft} onSubmit={(event) => void savePlan(event)} onClose={() => setPlanEditorOpen(false)} />}
        </>
      ) : (
        <>
          <section className="panel audit-plan-overview" aria-labelledby="audit-plan-title">
            <header className="audit-plan-header">
              <div>
                <p className="detail-label">PLANIFICACIÓN CONTROLADA</p>
                <div className="audit-plan-title-row"><h2 id="audit-plan-title">Plan de auditoría</h2><span className={`badge audit-plan-status ${pendingApproval ? 'pending' : plan.status.toLowerCase()}`}>{pendingApproval ? 'Pendiente de aprobación' : auditPlanStatusLabels[plan.status]}</span></div>
                <p className="muted">La información base se toma del expediente de {audit.code}; aquí se documentan el método y la agenda.</p>
              </div>
              <div className="audit-plan-actions">
                {canEditPlan && <button type="button" className="button secondary" onClick={openPlanEditor}>Editar plan</button>}
                {canManage && (plan.status === 'DRAFT' || (plan.status === 'READY' && !pendingApproval)) && <button ref={approvalRequestTriggerRef} type="button" className="button primary" onClick={() => void openApprovalRequestModal()} disabled={approvalSaving}>Enviar a aprobación</button>}
                {canDecideApproval && <button type="button" className="button primary" onClick={() => void approvePlan()} disabled={decisionSaving}>Aprobar plan</button>}
                {canDecideApproval && <button type="button" className="button secondary" onClick={() => { setPlanError(''); setDecisionComment(''); setDecisionModalOpen(true) }} disabled={decisionSaving}>Devolver para ajustes</button>}
                {canManage && (plan.status === 'DRAFT' || plan.status === 'READY') && <button type="button" className="button danger small-button" onClick={() => void changePlanStatus('CANCELLED')} disabled={statusSaving}>Cancelar</button>}
              </div>
            </header>
            {planError && <p className="form-error" role="alert">{planError}</p>}
            {plan.status === 'APPROVED' && plan.approvedBy && <p className="audit-plan-approval-note" role="status">Aprobado por <strong>{plan.approvedBy.name}</strong> el {formatDate(plan.approvedAt)}. El contenido aprobado es de solo lectura.</p>}
            {plan.status === 'FINALIZADO' && <p className="audit-plan-completed-note" role="status"><strong>Plan finalizado.</strong> Se completó el {formatDate(plan.completedAt)}. El historial y los informes oficiales aprobados permanecen sin cambios.</p>}
            {plan.status === 'READY' && pendingApproval && <p className="audit-plan-ready-note" role="status"><strong>Pendiente de aprobación.</strong> Aprobador designado: <strong>{pendingApproval.approver.name}</strong>. Solicitud enviada el {formatDate(pendingApproval.requestedAt)}.</p>}
            {plan.status === 'READY' && !pendingApproval && <p className="audit-plan-ready-note" role="status">Este plan histórico está listo para aprobación, pero todavía no tiene un aprobador asignado.</p>}
            {(plan.approvalRequests?.length ?? 0) > 0 && <ApprovalHistory approvals={plan.approvalRequests} />}
             <div className="audit-plan-audit-context">
               <div><span>Objetivo</span><strong>{audit.objectives || 'Sin objetivo registrado'}</strong></div>
               <div><span>Alcance</span><strong>{audit.scope}</strong></div>
               <div><span>Criterios</span><strong>{audit.criteria}</strong></div>
                <div><span>Periodo planificado · ejecución real</span><strong>{formatAuditPlannedPeriod(audit.plannedDate, audit.plannedEndDate, (value) => formatDate(value))}{audit.startDate ? ` · ${formatDate(audit.startDate)}` : ''}{audit.endDate ? ` · ${formatDate(audit.endDate)}` : ''}</strong></div>
               <div><span>Programa de auditoría</span><strong>{audit.auditProgramId || 'Sin programa asociado'}</strong></div>
              </div>
             <div className="audit-plan-progress-summary" aria-label="Avance de la agenda">
               <div><span>Avance de agenda</span><strong>{agendaProgress}%</strong><small>{completedActivities} de {agenda.length} actividades completadas</small></div>
               <span className="audit-plan-progress-track" role="progressbar" aria-label="Actividades completadas" aria-valuemin={0} aria-valuemax={agenda.length || 1} aria-valuenow={completedActivities}><i style={{ width: `${agendaProgress}%` }} /></span>
               <div className="audit-plan-progress-facts"><span><strong>{agenda.filter((activity) => activity.status === 'IN_PROGRESS').length}</strong> en curso</span><span><strong>{agenda.filter((activity) => activity.status === 'PLANNED').length}</strong> programadas</span></div>
             </div>
             {completion && <PlanCompletionSummary completion={completion} />}
             <div className="audit-plan-content-grid">
              <PlanField label="Metodología" value={plan.methodology} />
              <PlanField label="Método de muestreo" value={plan.samplingMethod} empty="No especificado." />
              <PlanField label="Recursos" value={plan.resources} empty="No registrados." />
              <PlanField label="Observaciones" value={plan.notes} empty="Sin observaciones." />
            </div>
          </section>

           {planEditorOpen && canEditPlan && <PlanEditorModal draft={planDraft} saving={planSaving} error={planError} editing onChange={setPlanDraft} onSubmit={(event) => void savePlan(event)} onClose={() => setPlanEditorOpen(false)} />}

          <section className="panel audit-plan-agenda" aria-labelledby="audit-plan-agenda-title">
            <header className="audit-plan-section-header">
              <div><p className="detail-label">SECUENCIA PROGRAMADA</p><h2 id="audit-plan-agenda-title">Agenda de auditoría</h2><p className="muted">Orden cronológico de reuniones, revisiones y entrevistas. Las actividades sin proceso sirven para coordinar momentos generales.</p></div>
              {canEditPlan && <button type="button" className="button primary" onClick={openNewActivity}>+ Añadir actividad</button>}
            </header>
            {agenda.length === 0 ? (
              <div className="audit-plan-agenda-empty" role="status"><strong>Agenda vacía</strong><p>Añade al menos una actividad para poder marcar el plan como listo.</p>{canEditPlan && <button type="button" className="button secondary" onClick={openNewActivity}>Añadir primera actividad</button>}</div>
             ) : (
               <div className="audit-plan-agenda-table-wrap">
                 <table className="audit-plan-agenda-table">
                   <thead><tr><th>Horario</th><th>Tipo de actividad</th><th>Proceso</th><th>Responsable</th><th>Modalidad / lugar</th><th>Estado</th><th><span className="sr-only">Acciones</span></th></tr></thead>
                   <tbody>
                     {agenda.map((activity, index) => {
                       const dateKey = new Date(activity.scheduledStart).toISOString().slice(0, 10)
                       const previousDateKey = index > 0 ? new Date(agenda[index - 1].scheduledStart).toISOString().slice(0, 10) : null
                       const expanded = expandedActivityId === activity.id
                       return <Fragment key={activity.id}>
                         {dateKey !== previousDateKey && <tr className="audit-plan-agenda-date-row" key={`${activity.id}-date`}><th colSpan={7}>{formatDate(activity.scheduledStart)}</th></tr>}
                         <tr className={`audit-plan-agenda-row${expanded ? ' is-expanded' : ''}`} key={activity.id}>
                           <td data-label="Horario"><strong>{formatTime(activity.scheduledStart)}</strong><span>{formatTime(activity.scheduledEnd)}</span></td>
                           <td data-label="Tipo de actividad"><strong>{auditPlanActivityTypeLabels[activity.type]}</strong>{activity.description && <small>{activity.description}</small>}</td>
                           <td data-label="Proceso">{activity.process ? <><strong>{activity.process.code ?? 'Sin código'}</strong><span>{activity.process.name}</span></> : <span>Actividad general</span>}</td>
                           <td data-label="Responsable">{activity.responsible?.name ?? 'Sin asignar'}</td>
                           <td data-label="Modalidad / lugar">{activity.location ?? 'Sin especificar'}</td>
                           <td data-label="Estado"><span className={`badge audit-plan-activity-status ${activity.status.toLowerCase()}`}>{auditPlanActivityStatusLabels[activity.status]}</span></td>
                           <td data-label="Acciones"><div className="audit-plan-agenda-row-actions"><button type="button" className="button primary small-button" onClick={() => void toggleActivityExecution(activity.id)} aria-expanded={expanded}>{expanded ? 'Cerrar' : 'Gestionar'}</button>{canEditPlan && <><button type="button" className="text-button" onClick={() => openExistingActivity(activity)} disabled={activitySaving}>Editar</button><button type="button" className="text-button is-danger" onClick={() => void removeActivity(activity)} disabled={activitySaving}>Retirar</button></>}</div></td>
                         </tr>
                          {expanded && <tr className="audit-plan-agenda-detail-row" key={`${activity.id}-detail`}><td colSpan={7}><ActivityAuditorSummary auditors={activity.auditors ?? []} /><AuditPlanActivityExecution audit={audit} plan={plan} activity={activity} canWrite={canWrite} readOnly={readOnly} onUpdated={updatePlan} onNotice={onNotice} onDirtyChange={(dirty) => setDirtyExecutionIds((current) => { const next = new Set(current); if (dirty) next.add(activity.id); else next.delete(activity.id); return next })} onOpenChecklistItem={onOpenChecklistItem} onCreateChecklistItem={(selectedActivity) => onCreateChecklistItem(selectedActivity, updatePlan)} onRequestChecklistProposals={(selectedActivity) => onRequestChecklistProposals(selectedActivity, updatePlan)} onCreateFinding={onCreateFinding} onOpenChecklistFindings={onOpenChecklistFindings} onOpenFinding={onOpenFinding} /></td></tr>}
                       </Fragment>
                     })}
                   </tbody>
                 </table>
               </div>
             )}
            {retiredActivities.length > 0 && <details className="audit-plan-retired"><summary>Actividades retiradas ({retiredActivities.length})</summary><ul>{retiredActivities.map((activity) => <li key={activity.id}><strong>{auditPlanActivityTypeLabels[activity.type]}</strong><span>{formatDate(activity.scheduledStart)}</span><span>{auditPlanActivityStatusLabels[activity.status]}</span></li>)}</ul></details>}
          </section>

          {unlinkedFindings.length > 0 && <section className="panel audit-plan-unlinked-findings" aria-labelledby="audit-plan-unlinked-findings-title">
            <header className="audit-plan-section-header">
              <div><p className="detail-label">TRAZABILIDAD CONSERVADA</p><h2 id="audit-plan-unlinked-findings-title">Hallazgos sin actividad vinculada</h2><p className="muted">Estos hallazgos permanecen disponibles aunque todavía no estén asociados a una actividad de la agenda.</p></div>
              <span className="audit-plan-resource-count">{unlinkedFindings.length}</span>
            </header>
            <div className="audit-findings-grid">{unlinkedFindings.map((finding) => <AuditPlanFindingCard key={finding.id} finding={finding} onOpenFinding={onOpenFinding} />)}</div>
          </section>}

          <section className="panel audit-plan-independence" aria-labelledby="audit-plan-independence-title">
            <header className="audit-plan-independence-header">
              <div className="audit-plan-independence-heading">
                <span className="audit-plan-independence-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M12 3 20 6v5c0 4.8-3.2 8.1-8 10-4.8-1.9-8-5.2-8-10V6l8-3Z" /><path d="m8.5 12 2.2 2.2 4.8-5" /></svg></span>
                <div>
                  <p className="detail-label">SALVAGUARDA</p>
                  <h2 id="audit-plan-independence-title">Control de independencia</h2>
                  <p className="muted">Mitigado documenta una salvaguarda; no equivale a Sin conflicto.</p>
                </div>
              </div>
            </header>
            {teamLoading ? <div className="audit-plan-inline-state"><span className="loader" />Cargando independencia…</div> : teamError ? <div className="audit-plan-inline-state audit-plan-inline-error" role="alert"><span>{teamError}</span><button type="button" className="button secondary small-button" onClick={() => void loadTeam()}>Reintentar</button></div> : (
              <>
                <div className={`audit-plan-independence-summary ${summary.conflicts > 0 ? 'is-conflict' : summary.pending > 0 ? 'is-pending' : summary.mitigated > 0 ? 'is-mitigated' : 'is-clear'}`} role="status" aria-live="polite">
                  <div><span className="audit-plan-independence-summary-label">Estado general</span><strong>{independenceSummaryLabel(members)}</strong></div>
                  <span>{summary.total} {summary.total === 1 ? 'integrante activo' : 'integrantes activos'} · {summary.leaders ? `${summary.leaders} ${summary.leaders === 1 ? 'líder asignado' : 'líderes asignados'}` : 'sin líder'}</span>
                </div>
                <div className="audit-plan-independence-metrics" aria-label="Resumen de independencia">
                  <div className="is-clear"><strong>{summary.clear}</strong><span>Sin conflicto</span></div>
                  <div className="is-mitigated"><strong>{summary.mitigated}</strong><span>Mitigados</span></div>
                  <div className="is-pending"><strong>{summary.pending}</strong><span>Pendientes</span></div>
                  <div className="is-conflict"><strong>{summary.conflicts}</strong><span>Conflictos</span></div>
                </div>
                {members.length === 0 ? <p className="audit-plan-independence-empty">No hay integrantes activos asignados a esta auditoría.</p> : <div className="audit-plan-member-list">{members.map((member) => <article key={member.id} className={`audit-plan-member-card ${independenceStatusClass(member.independenceStatus)}`}><div className="audit-plan-member-card-heading"><div><strong>{member.auditor.name}</strong><span>{auditTeamRoleLabels[member.role]} · {member.auditor.type === 'INTERNAL' ? 'Interno' : 'Externo'}</span></div><span className={`audit-plan-independence-badge ${independenceStatusClass(member.independenceStatus)}`}>{independenceStatusLabels[member.independenceStatus]}</span></div>{member.conflictDescription && <p><strong>Conflicto:</strong> {member.conflictDescription}</p>}{member.mitigationMeasures && <p><strong>Mitigación:</strong> {member.mitigationMeasures}</p>}</article>)}</div>}
              </>
            )}
          </section>
        </>
      )}

       {activityEditor && canEditPlan && (activeTeamMembers.length > 0 ? <ActivityEditorWithAuditors draft={activityDraft} users={responsibleUsers} processes={processOptions} members={activeTeamMembers} saving={activitySaving} error={activityError} editing={activityEditor !== 'new'} onChange={setActivityDraft} onSubmit={(event) => void saveActivity(event)} onClose={() => { if (!activitySaving) setActivityEditor(null) }} /> : <ActivityEditor draft={activityDraft} users={responsibleUsers} processes={processOptions} saving={activitySaving} error={activityError} editing={activityEditor !== 'new'} onChange={setActivityDraft} onSubmit={(event) => void saveActivity(event)} onClose={() => { if (!activitySaving) setActivityEditor(null) }} />)}
       {approvalModalOpen && canManage && <ApprovalRequestModal candidates={approvalCandidates} candidatesLoading={approvalCandidatesLoading} selectedId={approvalCandidateId} comment={approvalComment} loading={approvalSaving} error={approvalError} onSelected={setApprovalCandidateId} onComment={setApprovalComment} onSubmit={(event) => void submitApprovalRequest(event)} onClose={closeApprovalRequestModal} />}
       {decisionModalOpen && canDecideApproval && <PlanReturnModal comment={decisionComment} saving={decisionSaving} error={planError} onComment={setDecisionComment} onSubmit={(event) => void submitReturnDecision(event)} onClose={() => { if (!decisionSaving) setDecisionModalOpen(false) }} />}
    </div>
  )
}

export function PlanCompletionSummary({ completion }: { completion: NonNullable<AuditPlan['completion']> }) {
  const percent = (done: number, total: number) => total === 0 ? 100 : Math.round((done / total) * 100)
  const metrics = [
    { key: 'activities', label: 'Actividades', done: completion.activities.total - completion.activities.pending, total: completion.activities.total, detail: `${completion.activities.completed} ejecutadas · ${completion.activities.cancelled} justificadas` },
    { key: 'findings', label: 'Hallazgos', done: completion.findings.closed, total: completion.findings.total, detail: `${completion.findings.closed} verificados · ${completion.findings.pending} pendientes` },
    { key: 'tickets', label: 'Tickets', done: completion.tickets.resolvedOrClosed, total: completion.tickets.total, detail: completion.tickets.total === 0 ? 'Sin tickets relacionados' : `${completion.tickets.resolvedOrClosed} resueltos o cerrados · ${completion.tickets.pending} pendientes` },
  ]
  return <section className="audit-plan-completion" aria-labelledby="audit-plan-completion-title">
    <div className="audit-plan-completion-heading"><div><p className="detail-label">CONTROL DE CIERRE</p><h3 id="audit-plan-completion-title">Cumplimiento del plan</h3></div><span>{completion.pending.length === 0 ? 'Sin pendientes' : `${completion.pending.length} requisito(s) pendiente(s)`}</span></div>
    <div className="audit-plan-completion-metrics">{metrics.map((metric) => <div className="audit-plan-completion-metric" key={metric.key}><div><strong>{percent(metric.done, metric.total)}%</strong><span>{metric.label}</span></div><div className="audit-plan-completion-track" role="progressbar" aria-label={`Avance de ${metric.label.toLowerCase()}`} aria-valuemin={0} aria-valuemax={metric.total || 1} aria-valuenow={metric.done}><i style={{ width: `${percent(metric.done, metric.total)}%` }} /></div><small>{metric.total === 0 ? '0 registros' : `${metric.done} de ${metric.total}`} · {metric.detail}</small></div>)}</div>
    {completion.pending.length > 0 && <div className="audit-plan-completion-pending" role="status"><strong>Requisitos pendientes</strong><ul>{completion.pending.map((item) => <li key={item.key}><span>{item.label}</span><b>{item.count}</b></li>)}</ul></div>}
  </section>
}

const approvalStatusLabels: Record<AuditPlanApproval['status'], string> = {
  PENDING: 'Pendiente de aprobación',
  APPROVED: 'Aprobada',
  RETURNED: 'Devuelta para ajustes',
  CANCELLED: 'Cancelada',
}

function ApprovalHistory({ approvals }: { approvals: AuditPlanApproval[] }) {
  return <section className="audit-plan-approval-history" aria-labelledby="audit-plan-approval-history-title">
    <div className="audit-plan-approval-history-heading">
      <div><p className="detail-label">TRAZABILIDAD</p><h3 id="audit-plan-approval-history-title">Historial de aprobación</h3></div>
      <span>{approvals.length} {approvals.length === 1 ? 'ciclo' : 'ciclos'}</span>
    </div>
    <ol>
      {approvals.map((approval) => <li key={approval.id} className={`audit-plan-approval-history-item ${approval.status.toLowerCase()}`}>
        <div className="audit-plan-approval-history-marker" aria-hidden="true" />
        <div className="audit-plan-approval-history-content">
          <div className="audit-plan-approval-history-title"><strong>{approvalStatusLabels[approval.status]}</strong><time dateTime={approval.decidedAt ?? approval.requestedAt}>{formatDate(approval.decidedAt ?? approval.requestedAt)}</time></div>
          <p>Solicitó <strong>{approval.requestedBy.name}</strong> a <strong>{approval.approver.name}</strong>.</p>
          {approval.requestComment && <p className="audit-plan-approval-comment"><span>Observación de solicitud</span>{approval.requestComment}</p>}
          {approval.decidedBy && <p>Decidió <strong>{approval.decidedBy.name}</strong>{approval.decidedAt ? ` el ${formatDate(approval.decidedAt)}` : ''}.</p>}
          {approval.resolutionComment && <p className="audit-plan-approval-comment"><span>Motivo de resolución</span>{approval.resolutionComment}</p>}
        </div>
      </li>)}
    </ol>
  </section>
}

export function ApprovalRequestModal({ candidates, candidatesLoading, selectedId, comment, loading, error, onSelected, onComment, onSubmit, onClose }: { candidates: AuditPlanApprovalPerson[]; candidatesLoading: boolean; selectedId: string; comment: string; loading: boolean; error: string; onSelected: (value: string) => void; onComment: (value: string) => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onClose: () => void }) {
  const approverSelectRef = useRef<HTMLSelectElement>(null)
  const modalRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (!candidatesLoading) approverSelectRef.current?.focus()
  }, [candidatesLoading])

  function handleKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key !== 'Tab') return
    const focusable = Array.from(modalRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), select:not([disabled]), textarea:not([disabled])') ?? [])
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return <div className="drawer-backdrop centered-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !loading) onClose() }}>
    <form ref={modalRef} className="drawer centered-modal company-modal audit-plan-approval-modal" onKeyDown={handleKeyDown} onSubmit={onSubmit} role="dialog" aria-modal="true" aria-labelledby="audit-plan-approval-title" aria-describedby="audit-plan-approval-description">
      <header className="company-modal-header">
        <div className="company-modal-icon audit-plan-approval-icon"><FileCheckIcon /></div>
        <div className="company-modal-title"><p className="eyebrow">REVISIÓN CONTROLADA</p><h2 id="audit-plan-approval-title">Enviar a aprobación</h2><p id="audit-plan-approval-description" className="company-modal-subtitle">Solicita la revisión y aprobación del plan de auditoría.</p></div>
        <button type="button" className="icon-button" aria-label="Cerrar solicitud" onClick={onClose} disabled={loading} autoFocus={candidatesLoading}>×</button>
      </header>
      <div className="audit-plan-approval-modal-body">
        <label><span className="audit-plan-field-label">Aprobador autorizado <span className="audit-plan-required" aria-hidden="true">*</span></span>
          <span className="audit-plan-field-help">Responsable de revisar y aprobar el plan de auditoría.</span>
          <select ref={approverSelectRef} value={selectedId} onChange={(event) => onSelected(event.target.value)} disabled={loading || candidatesLoading} required>
            <option value="">{candidatesLoading ? 'Cargando aprobadores…' : 'Selecciona un aprobador'}</option>
            {candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name} · {candidate.role === 'SUPERUSER' ? 'Superusuario' : 'Administrador de empresa'}</option>)}
          </select>
        </label>
        <label><span className="audit-plan-field-label">Observaciones <span className="muted">Opcional</span></span>
          <textarea value={comment} onChange={(event) => onComment(event.target.value)} maxLength={5000} rows={4} disabled={loading} placeholder="Añade instrucciones o información relevante para la revisión del plan..." />
        </label>
        <div className="audit-plan-approval-info" role="status">
          <InfoIcon />
          <div><strong>Proceso de aprobación</strong><p>Al enviar la solicitud, el plan quedará pendiente de aprobación por parte del responsable seleccionado.</p></div>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="drawer-actions"><button type="button" className="button secondary" onClick={onClose} disabled={loading}>Cancelar</button><button type="submit" className="button primary" disabled={loading || candidatesLoading || !selectedId}>{loading ? 'Enviando…' : <><SendIcon />Enviar solicitud</>}</button></div>
      </div>
    </form>
  </div>
}

function PlanReturnModal({ comment, saving, error, onComment, onSubmit, onClose }: { comment: string; saving: boolean; error: string; onComment: (value: string) => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onClose: () => void }) {
  return <div className="drawer-backdrop centered-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose() }}>
    <form className="drawer centered-modal company-modal audit-plan-approval-modal" onSubmit={onSubmit} role="dialog" aria-modal="true" aria-labelledby="audit-plan-return-title">
      <header className="company-modal-header">
        <div className="company-modal-icon status-warning" aria-hidden="true">!</div>
        <div className="company-modal-title"><p className="eyebrow">DEVOLUCIÓN</p><h2 id="audit-plan-return-title">Devolver para ajustes</h2><p className="company-modal-subtitle">El motivo será visible en el historial y orientará la nueva versión del plan.</p></div>
        <button type="button" className="icon-button" aria-label="Cerrar devolución" onClick={onClose} disabled={saving}>×</button>
      </header>
      <div className="audit-plan-approval-modal-body">
        <label>Motivo de la devolución
          <textarea value={comment} onChange={(event) => onComment(event.target.value)} minLength={3} maxLength={5000} rows={5} required autoFocus disabled={saving} placeholder="Explica qué debe ajustarse antes de aprobar el plan." />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="drawer-actions"><button type="button" className="button secondary" onClick={onClose} disabled={saving}>Cancelar</button><button type="submit" className="button danger" disabled={saving}>{saving ? 'Guardando…' : 'Devolver para ajustes'}</button></div>
      </div>
    </form>
  </div>
}

function PlanField({ label, value, empty = 'Sin información registrada.' }: { label: string; value: string | null; empty?: string }) {
  return <div><span>{label}</span><p>{value?.trim() || empty}</p></div>
}

export function PlanEditorModal(props: PlanEditorProps) {
  return <div className="drawer-backdrop centered-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose() }}><PlanEditor {...props} /></div>
}

type PlanEditorProps = {
  draft: AuditPlanDraft
  saving: boolean
  error: string
  editing: boolean
  onChange: (draft: AuditPlanDraft) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onClose: () => void
}

export function PlanEditor({ draft, saving, error, editing, onChange, onSubmit, onClose }: PlanEditorProps) {
  const initialMethodologyOption = auditPlanMethodologyOptions.includes(draft.methodology as typeof auditPlanMethodologyOptions[number])
    ? draft.methodology
    : draft.methodology ? 'Otra' : ''
  const initialSamplingOption = auditPlanSamplingMethodOptions.includes(draft.samplingMethod as typeof auditPlanSamplingMethodOptions[number])
    ? draft.samplingMethod
    : draft.samplingMethod ? 'Otro' : ''
  const [methodologyOption, setMethodologyOption] = useState<string>(initialMethodologyOption)
  const [methodologyDetail, setMethodologyDetail] = useState(() => {
    if (!draft.methodology) return ''
    if (initialMethodologyOption === 'Otra' || initialMethodologyOption === 'Metodología combinada') return draft.methodology
    return ''
  })
  const [samplingOption, setSamplingOption] = useState<string>(initialSamplingOption)
  const [samplingDetail, setSamplingDetail] = useState(() => initialSamplingOption === 'Otro' ? draft.samplingMethod : '')
  const methodologyNeedsDetail = methodologyOption === 'Otra' || methodologyOption === 'Metodología combinada'
  const samplingNeedsDetail = samplingOption === 'Otro'

  function selectMethodology(value: string) {
    setMethodologyOption(value)
    setMethodologyDetail('')
    const requiresDetail = value === 'Otra' || value === 'Metodología combinada'
    onChange({ ...draft, methodology: requiresDetail ? '' : value })
  }

  function selectSamplingMethod(value: string) {
    setSamplingOption(value)
    setSamplingDetail('')
    onChange({ ...draft, samplingMethod: value === 'Otro' ? '' : value })
  }

  return <form className="drawer centered-modal company-modal audit-plan-editor-modal" onSubmit={onSubmit} role="dialog" aria-modal="true" aria-labelledby="audit-plan-editor-title">
    <header className="company-modal-header">
      <div>
        <p className="detail-label">{editing ? 'EDITAR PLAN' : 'NUEVO PLAN'}</p>
        <h2 id="audit-plan-editor-title">{editing ? 'Ajustar la preparación' : 'Crear plan de auditoría'}</h2>
        <p className="muted">El objetivo, alcance, criterios y fechas permanecen en la información general de la auditoría.</p>
      </div>
      <button type="button" className="icon-button" aria-label="Cerrar editor" onClick={onClose} disabled={saving}>×</button>
    </header>
    <div className="audit-plan-editor-body">
      <label>Metodología
        <select value={methodologyOption} onChange={(event) => selectMethodology(event.target.value)} disabled={saving} required>
          <option value="">Selecciona una metodología</option>
          {auditPlanMethodologyOptions.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      </label>
      {methodologyNeedsDetail && <label>{methodologyOption === 'Metodología combinada' ? 'Especifica la metodología combinada' : 'Especifica la metodología'}
        <input value={methodologyDetail} onChange={(event) => { setMethodologyDetail(event.target.value); onChange({ ...draft, methodology: event.target.value }) }} maxLength={5000} required disabled={saving} placeholder="Describe la metodología que se aplicará." />
      </label>}
      <label>Método de muestreo
        <select value={samplingOption} onChange={(event) => selectSamplingMethod(event.target.value)} disabled={saving}>
          <option value="">Selecciona un método de muestreo</option>
          {auditPlanSamplingMethodOptions.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      </label>
      {samplingNeedsDetail && <label>Especifica el método de muestreo
        <input value={samplingDetail} onChange={(event) => { setSamplingDetail(event.target.value); onChange({ ...draft, samplingMethod: event.target.value }) }} maxLength={5000} required disabled={saving} placeholder="Describe el método de muestreo." />
      </label>}
      <label>Recursos
        <input value={draft.resources} onChange={(event) => onChange({ ...draft, resources: event.target.value })} maxLength={5000} disabled={saving} placeholder="Personas, documentos o herramientas" />
      </label>
      <label>Observaciones
        <textarea value={draft.notes} onChange={(event) => onChange({ ...draft, notes: event.target.value })} maxLength={10000} rows={3} disabled={saving} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="drawer-actions">
        <button type="button" className="button secondary" onClick={onClose} disabled={saving}>Cancelar</button>
        <button type="submit" className="button primary" disabled={saving}>{saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear plan'}</button>
      </div>
    </div>
  </form>
}

export function ActivityCard({ activity: sourceActivity, canEdit, busy, onEdit, onRemove }: { activity: AuditPlanActivity; canEdit: boolean; busy: boolean; onEdit: () => void; onRemove: () => void }) {
  const customProcess = customProcessFromNotes(sourceActivity.notes)
  const activity = sourceActivity.notes ? {
    ...sourceActivity,
    notes: activityNotesWithoutCustomProcess(sourceActivity.notes),
    process: sourceActivity.process ?? (customProcess ? { id: otherProcessOption, name: customProcess, code: null, companyId: '' } : null),
  } : sourceActivity
  return <article className="audit-plan-activity-card"><div className="audit-plan-activity-time"><strong>{formatTime(activity.scheduledStart)}</strong><span>{formatTime(activity.scheduledEnd)}</span><small>{formatDate(activity.scheduledStart)}</small></div><div className="audit-plan-activity-body"><div className="audit-plan-activity-heading"><div><span className="audit-plan-activity-type">{auditPlanActivityTypeLabels[activity.type]}</span><h3>{auditPlanActivityTypeLabels[activity.type]}</h3></div><span className={`badge audit-plan-activity-status ${activity.status.toLowerCase()}`}>{auditPlanActivityStatusLabels[activity.status]}</span></div>{activity.description && <p>{activity.description}</p>}<div className="audit-plan-activity-meta"><span><small>Proceso</small><strong>{activity.process ? `${activity.process.code ?? 'Sin código'} · ${activity.process.name}` : 'Actividad general'}</strong></span><span><small>Responsable</small><strong>{activity.responsible?.name ?? 'Sin asignar'}</strong></span>{activity.location && <span><small>Modalidad / lugar</small><strong>{activity.location}</strong></span>}</div>{activity.notes && <p className="audit-plan-activity-note">{activity.notes}</p>}{canEdit && <div className="audit-plan-activity-actions"><button type="button" className="button secondary small-button" onClick={onEdit} disabled={busy}>Editar</button><button type="button" className="button danger small-button" onClick={onRemove} disabled={busy}>Retirar</button></div>}</div></article>
}

function ActivityEditor({ draft, users, processes, saving, error, editing, onChange, onSubmit, onClose }: { draft: AuditPlanActivityDraft; users: QualityUser[]; processes: Process[]; saving: boolean; error: string; editing: boolean; onChange: (draft: AuditPlanActivityDraft) => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onClose: () => void }) {
  if (Object.prototype.hasOwnProperty.call(draft, 'locationMode')) return <ActivityEditorWithAuditors draft={draft} users={users} processes={processes} members={[]} saving={saving} error={error} editing={editing} onChange={onChange} onSubmit={onSubmit} onClose={onClose} />
  return <div className="drawer-backdrop centered-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><form className="drawer centered-modal company-modal quality-plan-activity-modal" onSubmit={onSubmit} role="dialog" aria-modal="true" aria-labelledby="audit-plan-activity-title"><div className="company-modal-header"><div className="company-modal-icon" aria-hidden="true">◷</div><div className="company-modal-title"><p className="eyebrow">{editing ? 'EDITAR AGENDA' : 'NUEVA ACTIVIDAD'}</p><h2 id="audit-plan-activity-title">{editing ? 'Editar actividad' : 'Añadir actividad'}</h2><p className="company-modal-subtitle">Programa un momento concreto de la auditoría. El backend validará fechas, responsable, proceso y solapamientos.</p></div><button type="button" className="icon-button" aria-label="Cerrar" onClick={onClose}>×</button></div><div className="quality-plan-activity-body"><div className="form-grid"><label>Tipo<select value={draft.type} onChange={(event) => onChange({ ...draft, type: event.target.value as AuditPlanActivityDraft['type'] })}>{(Object.keys(auditPlanActivityTypeLabels) as AuditPlanActivityDraft['type'][]).map((type) => <option key={type} value={type}>{auditPlanActivityTypeLabels[type]}</option>)}</select></label></div><div className="form-grid"><label>Inicio<input type="datetime-local" value={draft.scheduledStart} onChange={(event) => onChange({ ...draft, scheduledStart: event.target.value })} required /></label><label>Fin<input type="datetime-local" value={draft.scheduledEnd} onChange={(event) => onChange({ ...draft, scheduledEnd: event.target.value })} required /></label></div><div className="form-grid"><label>Proceso vinculado<select value={draft.processId} onChange={(event) => onChange({ ...draft, processId: event.target.value })}><option value="">Actividad general</option>{processes.map((process) => <option key={process.id} value={process.id}>{process.code ?? 'Sin código'} · {process.name}</option>)}</select></label><label>Responsable<select value={draft.responsibleId} onChange={(event) => onChange({ ...draft, responsibleId: event.target.value })}><option value="">Sin asignar</option>{users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label></div><label>Descripción<textarea value={draft.description} onChange={(event) => onChange({ ...draft, description: event.target.value })} maxLength={5000} rows={3} /></label><label>Modalidad o lugar<input value={draft.location} onChange={(event) => onChange({ ...draft, location: event.target.value })} maxLength={500} placeholder="Ej. Presencial · Planta principal" /></label><label>Notas<textarea value={draft.notes} onChange={(event) => onChange({ ...draft, notes: event.target.value })} maxLength={5000} rows={2} /></label>{error && <p className="form-error" role="alert">{error}</p>}</div><div className="drawer-actions"><button type="button" className="button secondary" onClick={onClose} disabled={saving}>Cancelar</button><button type="submit" className="button primary" disabled={saving}>{saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Añadir actividad'}</button></div></form></div>
}
