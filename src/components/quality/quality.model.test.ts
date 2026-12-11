import { describe, expect, it } from 'vitest'
import type { Audit, AuditCorrectiveAction } from '../../types'
import {
  actionStatusLabels,
  actionTransitions,
  auditEvidenceStorageSummary,
  auditCloseBlockers,
  auditChecklistAIContext,
  auditChecklistAIGenerationPayload,
  auditChecklistAIErrorMessage,
  auditEvidenceActivityLinkErrorMessage,
  auditEvidenceActivityLinkRequest,
  auditFindingActivityLinkErrorMessage,
  auditExecutionSummary,
  auditStatusLabels,
  auditTransitions,
  checklistResultLabels,
  checklistResults,
  checklistCriteriaFromAIProposal,
  draftFromAudit,
  dedupeAuditChecklistAIProposals,
  emptyActionDraft,
  emptyAuditDraft,
  emptyChecklistItemDraft,
  emptyFindingDraft,
  eventLabel,
  evidenceFileRelationLabel,
  findingSeverityLabels,
  findingDescriptionRepeatsTitle,
  findingStatusLabels,
  findingTitleFromDescription,
  findingTransitions,
  findingTypeLabels,
  formatBytes,
  formatAuditPlannedPeriod,
  plannedAuditDurationDays,
  isAuditActionOverdue,
  isTerminalAudit,
  mergeAuditChecklistActivityItemIds,
  mergeAuditEvidenceActivityIds,
  mergeAuditFindingActivityIds,
  pendingEfficacyFindings,
} from './quality.model'

const baseAudit = {
  id: 'audit-1',
  companyId: 'company-1',
  processId: 'process-1',
  code: 'AUD-001',
  title: 'Auditoría interna',
  auditType: 'Interna',
  status: 'PLANNED',
  scope: 'Alcance',
  objectives: null,
  criteria: 'Criterios',
  plannedDate: null,
  plannedEndDate: null,
  startDate: null,
  endDate: null,
  summary: null,
  process: { id: 'process-1', companyId: 'company-1', name: 'Proceso', code: 'PROC-01' },
  leadAuditor: null,
  responsible: null,
  findings: [],
  evidences: [],
  evidenceFiles: [],
  relatedProcesses: [],
  procedures: [],
  checklists: [],
  checklistProgress: null,
  indicators: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
} as unknown as Audit

describe('quality.model', () => {
  it('formats the planned audit period and calculates inclusive duration', () => {
    const format = (value: string) => value.slice(0, 10)
    expect(plannedAuditDurationDays('2026-03-01', '2026-03-03')).toBe(3)
    expect(formatAuditPlannedPeriod('2026-03-01', '2026-03-03', format)).toBe('2026-03-01 – 2026-03-03')
    expect(formatAuditPlannedPeriod('2026-03-01', null, format)).toBe('2026-03-01 · finalización pendiente')
  })

  it('exposes audit status labels and legal transitions', () => {
    expect(auditStatusLabels.PLANNED).toBe('Planificada')
    expect(auditTransitions.PLANNED.map((item) => item.to)).toEqual(['IN_PROGRESS', 'CANCELLED'])
    expect(auditTransitions.IN_PROGRESS.map((item) => item.to)).toEqual(['CLOSED', 'CANCELLED'])
    expect(auditTransitions.CLOSED).toEqual([])
    expect(auditTransitions.CANCELLED).toEqual([])
  })

  it('detects terminal audits', () => {
    expect(isTerminalAudit({ status: 'CLOSED' })).toBe(true)
    expect(isTerminalAudit({ status: 'CANCELLED' })).toBe(true)
    expect(isTerminalAudit({ status: 'PLANNED' })).toBe(false)
    expect(isTerminalAudit({ status: 'IN_PROGRESS' })).toBe(false)
  })

  it('mirrors the finding lifecycle and catalogs', () => {
    expect(findingStatusLabels.VERIFIED).toBe('Verificado')
    expect(findingTransitions.OPEN.map((item) => item.to)).toEqual(['IN_PROGRESS', 'RESOLVED'])
    expect(findingTransitions.IN_PROGRESS.map((item) => item.to)).toEqual(['RESOLVED'])
    expect(findingTransitions.RESOLVED.map((item) => item.to)).toEqual(['VERIFIED'])
    expect(findingTransitions.VERIFIED).toEqual([])
    expect(findingTypeLabels.NONCONFORMITY).toBe('No conformidad')
    expect(findingSeverityLabels.MAJOR).toBe('Mayor')
  })

  it('mirrors the corrective action machine and result catalog', () => {
    expect(actionStatusLabels.OPEN).toBe('Abierta')
    expect(actionTransitions.OPEN.map((item) => item.to)).toEqual(['IN_PROGRESS', 'CANCELLED'])
    expect(actionTransitions.IN_PROGRESS.map((item) => item.to)).toEqual(['COMPLETED', 'CANCELLED'])
    expect(actionTransitions.COMPLETED).toEqual([])
    expect(actionTransitions.CANCELLED).toEqual([])
    expect(checklistResults).toEqual(['PENDING', 'CONFORM', 'NON_CONFORM', 'NOT_APPLICABLE'])
    expect(checklistResultLabels.NON_CONFORM).toBe('No conforme')
  })

  it('builds empty drafts and formats helpers', () => {
    expect(emptyAuditDraft).toMatchObject({ title: '', auditType: '', leadAuditorId: '', responsibleId: '', processIds: [], procedureIds: [] })
    expect(emptyFindingDraft).toMatchObject({ title: '', type: 'NONCONFORMITY', severity: 'MINOR', itemId: '', processId: '', procedureId: '' })
    expect(emptyActionDraft).toMatchObject({ title: '', priority: 'MEDIUM', required: true })
    expect(emptyChecklistItemDraft).toMatchObject({ description: '', criteria: '', source: '', dimension: '', origin: 'MANUAL', required: true })
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB')
    expect(eventLabel({ eventType: 'AUDIT_CREATED' } as never)).toContain('Auditoría')
    expect(eventLabel({ eventType: 'FINDING_CREATED' } as never)).toContain('Hallazgo')
    expect(eventLabel({ eventType: 'IMMEDIATE_CORRECTION_CREATED' } as never)).toContain('Corrección inmediata')
    expect(eventLabel({ eventType: 'EFFICACY_EVALUATION_COMPLETED' } as never)).toContain('eficacia')
  })

  it('generates valid finding titles from descriptions without treating historical titles as drafts', () => {
    expect(findingTitleFromDescription('  No se encontró   el registro firmado. ')).toBe('No se encontró el registro firmado.')
    expect(findingTitleFromDescription('x')).toBe('Hallazgo: x')
    expect(findingTitleFromDescription('a'.repeat(205))).toHaveLength(200)
    expect(findingDescriptionRepeatsTitle('No se encontró el registro firmado.', 'No se encontró   el registro firmado.')).toBe(true)
    expect(findingDescriptionRepeatsTitle('Registro histórico', 'No se encontró el registro firmado.')).toBe(false)
  })

  it('deduplicates Checky proposals against existing questions and each other', () => {
    const proposals = dedupeAuditChecklistAIProposals(
      ['¿Se documenta el proceso?'],
      [{ question: ' ¿SE DOCUMENTA  EL PROCESO? ' }, { question: '¿Se revisa la evidencia?' }, { question: '¿Se revisa la evidencia?' }],
    )
    expect(proposals).toEqual([{ question: '¿Se revisa la evidencia?' }])
  })

  it('builds only the allowed contextual generation payload', () => {
    expect(auditChecklistAIGenerationPayload()).toEqual({})
    expect(auditChecklistAIGenerationPayload({ activityId: 'activity-1', dimension: '' })).toEqual({ activityId: 'activity-1' })
    expect(auditChecklistAIGenerationPayload({ activityId: 'activity-1', dimension: 'EFFECTIVENESS' })).toEqual({ activityId: 'activity-1', dimension: 'EFFECTIVENESS' })
    expect(mergeAuditChecklistActivityItemIds(['item-existing', 'item-shared'], ['item-shared', 'item-created'])).toEqual(['item-existing', 'item-shared', 'item-created'])
    expect(mergeAuditFindingActivityIds(['finding-existing', 'finding-shared'], 'finding-shared')).toEqual(['finding-existing', 'finding-shared'])
    expect(mergeAuditFindingActivityIds(['finding-existing'], 'finding-created')).toEqual(['finding-existing', 'finding-created'])
    expect(mergeAuditEvidenceActivityIds(['evidence-existing', 'evidence-shared'], 'evidence-shared')).toEqual(['evidence-existing', 'evidence-shared'])
    expect(mergeAuditEvidenceActivityIds(['file-existing'], 'file-created')).toEqual(['file-existing', 'file-created'])
    expect(auditEvidenceActivityLinkRequest('url', ['evidence-existing'], 'evidence-created')).toEqual({ endpoint: 'evidences', field: 'evidenceIds', ids: ['evidence-existing', 'evidence-created'] })
    expect(auditEvidenceActivityLinkRequest('pdf', ['file-existing', 'file-created'], 'file-created')).toEqual({ endpoint: 'evidence-files', field: 'evidenceFileIds', ids: ['file-existing', 'file-created'] })
    expect(auditFindingActivityLinkErrorMessage(409, 'FINDING_LINKED_TO_ACTIVITY', 'A finding linked to an audit activity cannot be deleted', 'fallback')).toContain('ya está vinculado')
    expect(auditEvidenceActivityLinkErrorMessage(409, 'EVIDENCE_LINKED_TO_ACTIVITY', 'Evidence linked to an audit activity cannot be deleted', 'fallback')).toContain('vínculos históricos')
    expect(auditEvidenceActivityLinkErrorMessage(409, 'EVIDENCE_FILE_LINKED_TO_ACTIVITY', 'Evidence file linked to an audit activity cannot be deleted', 'fallback')).toContain('archivo')
    expect(auditEvidenceActivityLinkErrorMessage(409, undefined, 'Resources can only be linked while the activity is in progress', 'fallback')).toContain('nuevos vínculos')
    expect(checklistCriteriaFromAIProposal({ expectedEvidence: 'Registro firmado.', source: 'Procedimiento vigente', dimension: 'COMPLIANCE' })).toContain('Origen: Checky')
  })

  it('maps contextual Checky failures to Spanish messages without exposing provider details', () => {
    expect(auditChecklistAIErrorMessage(400, 'Invalid checklist generation data', 'fallback')).toContain('solicitud')
    expect(auditChecklistAIErrorMessage(403, 'Forbidden', 'fallback')).toContain('permisos')
    expect(auditChecklistAIErrorMessage(404, 'Activity not found', 'fallback')).toContain('no existe')
    expect(auditChecklistAIErrorMessage(409, 'Activity is completed', 'fallback')).toContain('ya no permite')
    expect(auditChecklistAIErrorMessage(429, 'Too many requests', 'fallback')).toContain('límite')
    expect(auditChecklistAIErrorMessage(502, 'Checky returned invalid checklist proposals', 'fallback')).toContain('inconsistente')
    expect(auditChecklistAIErrorMessage(503, 'Checky no tiene créditos disponibles', 'fallback')).toContain('créditos')
  })

  it('resolves proposal cards to their procedure and process context', () => {
    const context = auditChecklistAIContext({
      id: 'proposal-1',
      question: '¿Se revisa el procedimiento?',
      expectedEvidence: 'Registro de revisión.',
      sourceId: 'procedure-1',
      sourceType: 'PROCEDURE',
      source: 'PR-01 · Procedimiento comercial',
      dimension: 'COMPLIANCE',
      selected: true,
    }, {
      ...baseAudit,
      procedures: [{ id: 'procedure-1', code: 'PR-01', name: 'Procedimiento comercial', processId: 'process-1' }],
    } as unknown as Audit, [{
      id: 'process-1', companyId: 'company-1', code: 'PRO-MIS-001', name: 'Prestación del servicio', type: 'MISSIONAL', objective: '', description: null, version: null, frequency: null, organizationalArea: null, supervision: null, executionType: null, status: 'ACTIVE', thirdPartyProvided: false, critical: false, affectsAccounting: false, personalData: false, responsible: null, createdAt: '', updatedAt: '',
    }])
    expect(context).toEqual({
      process: 'Misional · PRO-MIS-001 · Prestación del servicio',
      processType: 'MISSIONAL',
      procedure: 'PR-01 · Procedimiento comercial',
      source: 'PR-01 · Procedimiento comercial',
      sourceTypeLabel: 'Procedimiento',
    })

    const sipocContext = auditChecklistAIContext({
      id: 'proposal-2', question: '¿Se controla la entrada?', expectedEvidence: 'Registro.', sourceId: 'sipoc-1', sourceType: 'SIPOC', source: 'Proceso · SIPOC INPUT', dimension: 'IMPLEMENTATION', selected: true,
    }, baseAudit, [])
    expect(sipocContext).toEqual({ process: null, processType: null, procedure: null, source: 'Proceso · SIPOC INPUT', sourceTypeLabel: 'SIPOC' })
  })

  it('maps an existing audit into the form draft with the anchor process first', () => {
    const draft = draftFromAudit({
      ...baseAudit,
      title: 'Existente',
      auditType: 'Externa',
      processId: 'process-9',
      relatedProcesses: [{ id: 'process-2' }, { id: 'process-9' }],
      procedures: [{ id: 'procedure-5' }],
    } as unknown as Audit)
    expect(draft).toMatchObject({ title: 'Existente', auditType: 'Externa', processIds: ['process-9', 'process-2'], procedureIds: ['procedure-5'] })
  })

  const item = (overrides: Record<string, unknown> = {}) => ({
    id: 'item-1',
    checklistId: 'checklist-1',
    description: '¿Se documenta el proceso?',
    criteria: 'Manual de calidad.',
    required: true,
    result: 'PENDING',
    observations: null,
    position: 1,
    ...overrides,
  })

  const action = (overrides: Partial<AuditCorrectiveAction> = {}): AuditCorrectiveAction => ({
    id: 'action-1',
    findingId: 'finding-1',
    title: 'Capacitar al equipo',
    description: 'Dictar una charla.',
    required: true,
    status: 'OPEN',
    priority: 'MEDIUM',
    dueDate: null,
    completedAt: null,
    responsible: null,
    progress: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  })

  const finding = (overrides: Record<string, unknown> = {}) => ({
    id: 'finding-1',
    auditId: 'audit-1',
    title: 'Hallazgo',
    description: 'Descripción.',
    type: 'OBSERVATION',
    severity: 'MINOR',
    status: 'OPEN',
    resolution: null,
    efficacyVerification: null,
    dueDate: null,
    responsible: null,
    itemId: null,
    process: null,
    procedure: null,
    actions: [],
    ...overrides,
  })

  const auditWith = (overrides: Record<string, unknown>): Audit => ({ ...baseAudit, ...overrides }) as unknown as Audit

  it('mirrors the server close gates with client-side blockers', () => {
    const checklist = { id: 'checklist-1', name: 'Lista', items: [item()] }
    const withChecklist = auditCloseBlockers(auditWith({ checklists: [checklist] }))
    expect(withChecklist).toEqual([
      { reason: 'CHECKLIST_PENDING', count: 1, message: '1 criterio(s) obligatorio(s) sin evaluar', section: 'checklist' },
    ])

    const withAction = auditCloseBlockers(auditWith({ findings: [finding({ actions: [action()] })] }))
    expect(withAction).toEqual([
      { reason: 'ACTIONS_PENDING', count: 1, message: '1 acción(es) correctiva(s) obligatoria(s) pendiente(s)', section: 'acciones' },
    ])

    const withEfficacy = auditCloseBlockers(auditWith({ findings: [finding({ type: 'NONCONFORMITY', status: 'RESOLVED' })] }))
    expect(withEfficacy).toEqual([
      { reason: 'EFFICACY_PENDING', count: 1, message: '1 no conformidad(es) sin verificación de eficacia', section: 'hallazgos' },
    ])

    // Sin requisitos pendientes no hay bloqueos; los opcionales y las acciones finales no cuentan.
    const clean = auditWith({
      checklists: [{ id: 'checklist-1', name: 'Lista', items: [item({ required: false }), item({ id: 'item-2', result: 'CONFORM' })] }],
      findings: [finding({ actions: [action({ status: 'COMPLETED' }), action({ id: 'action-2', required: false })] })],
    })
    expect(auditCloseBlockers(clean)).toEqual([])
  })

  it('blocks nonconform checklist items without a valid linked finding and pending evidence storage', () => {
    const audit = auditWith({
      checklists: [{ id: 'checklist-1', name: 'Lista', items: [item({ result: 'NON_CONFORM' })] }],
      evidenceFiles: [
        { id: 'file-ready', storageState: 'READY' },
        { id: 'file-pending', storageState: 'PENDING' },
        { id: 'file-failed', storageState: 'FAILED' },
        { id: 'file-delete', storageState: 'DELETE_PENDING' },
      ],
    })
    expect(auditCloseBlockers(audit)).toEqual(expect.arrayContaining([
      expect.objectContaining({ reason: 'CHECKLIST_FINDING_MISSING', count: 1, section: 'hallazgos' }),
      expect.objectContaining({ reason: 'EVIDENCE_PENDING', count: 1, section: 'evidencias' }),
      expect.objectContaining({ reason: 'EVIDENCE_FAILED', count: 1, section: 'evidencias' }),
      expect.objectContaining({ reason: 'EVIDENCE_DELETE_PENDING', count: 1, section: 'evidencias' }),
    ]))
    expect(auditEvidenceStorageSummary(audit)).toEqual({ READY: 1, PENDING: 1, FAILED: 1, DELETE_PENDING: 1 })
  })

  it('summarizes execution progress for the workspace and close panel', () => {
    const today = new Date('2026-06-15T12:00:00.000Z')
    const audit = auditWith({
      checklists: [{
        id: 'checklist-1',
        name: 'Lista',
        items: [
          item({ id: 'item-1', result: 'CONFORM' }),
          item({ id: 'item-2', result: 'NON_CONFORM' }),
          item({ id: 'item-3', result: 'NOT_APPLICABLE', required: false }),
          item({ id: 'item-4' }),
          item({ id: 'item-5', required: false, result: 'PENDING' }),
        ],
      }],
      findings: [
        finding({ id: 'finding-1', type: 'NONCONFORMITY' }),
        finding({ id: 'finding-2', status: 'VERIFIED' }),
        finding({ id: 'finding-3', type: 'OPPORTUNITY' }),
      ],
    })
    const summary = auditExecutionSummary(audit, today)
    expect(summary).toMatchObject({
      itemsTotal: 5,
      itemsEvaluated: 3,
      itemsPending: 2,
      itemsRequiredTotal: 3,
      itemsRequiredEvaluated: 2,
      itemsRequiredPending: 1,
      conform: 1,
      nonConform: 1,
      notApplicable: 1,
      findingsTotal: 3,
      findingsOpen: 2,
      findingsNonConformity: 1,
      findingsOpportunity: 1,
      actionsTotal: 0,
      actionsOpen: 0,
      actionsRequiredOpen: 0,
      actionsOverdue: 0,
    })
  })

  it('detects overdue corrective actions without counting final states', () => {
    const today = new Date('2026-06-15T12:00:00.000Z')
    expect(isAuditActionOverdue(action({ dueDate: '2026-06-14' }), today)).toBe(true)
    expect(isAuditActionOverdue(action({ dueDate: '2026-06-15' }), today)).toBe(false)
    expect(isAuditActionOverdue(action({ dueDate: '2026-06-14', status: 'COMPLETED' }), today)).toBe(false)
    expect(isAuditActionOverdue(action({ dueDate: '2026-06-14', status: 'CANCELLED' }), today)).toBe(false)
    expect(isAuditActionOverdue(action({ dueDate: null }), today)).toBe(false)
    expect(isAuditActionOverdue(action({ dueDate: 'no-fecha' }), today)).toBe(false)

    const summary = auditExecutionSummary(auditWith({ findings: [finding({ actions: [action({ dueDate: '2026-06-01' }), action({ id: 'action-2', dueDate: '2026-06-01', status: 'COMPLETED' })] })] }), today)
    expect(summary).toMatchObject({ actionsTotal: 2, actionsOpen: 1, actionsRequiredOpen: 1, actionsOverdue: 1 })
  })

  it('removes a completed required action from the open counter while keeping the finding open', () => {
    const summary = auditExecutionSummary(auditWith({ findings: [finding({ status: 'OPEN', actions: [action({ status: 'COMPLETED', required: true })] })] }))
    expect(summary).toMatchObject({ findingsOpen: 1, actionsTotal: 1, actionsOpen: 0, actionsRequiredOpen: 0 })
  })

  it('lists resolved nonconformities that still need an efficacy verification', () => {
    const audit = auditWith({
      findings: [
        finding({ id: 'finding-1', type: 'NONCONFORMITY', status: 'RESOLVED', efficacyVerification: null }),
        finding({ id: 'finding-2', type: 'NONCONFORMITY', status: 'RESOLVED', efficacyVerification: '  ab  ' }),
        finding({ id: 'finding-3', type: 'NONCONFORMITY', status: 'RESOLVED', efficacyVerification: 'Seguimiento satisfactorio.' }),
        finding({ id: 'finding-4', type: 'NONCONFORMITY', status: 'OPEN' }),
        finding({ id: 'finding-5', type: 'OBSERVATION', status: 'RESOLVED' }),
      ],
    })
    expect(pendingEfficacyFindings(audit).map((item) => item.id)).toEqual(['finding-1', 'finding-2'])
  })

  it('labels the relation of an evidence file with its origin record', () => {
    const audit = auditWith({
      checklists: [{ id: 'checklist-1', name: 'Lista', items: [item({ description: 'Criterio documental del proceso comercial' })] }],
      findings: [finding({ id: 'finding-9', title: 'No conformidad del proveedor', actions: [action({ id: 'action-9', title: 'Seguimiento al proveedor' })] })],
    })
    expect(evidenceFileRelationLabel({ id: 'f1', findingId: 'finding-9', actionId: null, itemId: null } as never, audit)).toBe('Hallazgo: No conformidad del proveedor')
    expect(evidenceFileRelationLabel({ id: 'f2', findingId: null, actionId: 'action-9', itemId: null } as never, audit)).toBe('Acción: Seguimiento al proveedor')
    expect(evidenceFileRelationLabel({ id: 'f3', findingId: null, actionId: null, itemId: 'item-1' } as never, audit)).toBe('Criterio: Criterio documental del proceso comercial')
    expect(evidenceFileRelationLabel({ id: 'f4', findingId: null, actionId: null, itemId: null } as never, audit)).toBe('Auditoría')
    expect(evidenceFileRelationLabel({ id: 'f5', findingId: 'finding-x', actionId: null, itemId: null } as never, audit)).toBe('Hallazgo: —')
  })
})
