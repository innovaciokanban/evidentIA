export type Role = 'SUPERUSER' | 'COMPANY_ADMIN' | 'COMPANY_USER'
export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED'
export type TicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'
export type TicketAuditEventType = 'TICKET_CREATED' | 'TICKET_UPDATED' | 'TICKET_ASSIGNED' | 'TICKET_ASSIGNMENT_REQUESTED' | 'TICKET_ASSIGNMENT_ACCEPTED' | 'TICKET_ASSIGNMENT_REJECTED' | 'TICKET_ASSIGNMENT_CANCELLED' | 'TICKET_ASSIGNMENT_SUPERSEDED' | 'TICKET_UNASSIGNED' | 'TICKET_STATUS_CHANGED' | 'TICKET_PRIORITY_CHANGED' | 'TICKET_DUE_DATE_CHANGED' | 'EVIDENCE_ATTACHED' | 'EVIDENCE_DELETED' | 'TICKET_DELETED'

export type User = { id: string; name: string; email: string; role: Role; companyId?: string | null; isActive?: boolean }
export type CompanyAdmin = Pick<User, 'id' | 'name' | 'email' | 'role' | 'companyId'>

export type Company = {
  id: string
  name: string
  identification: string
  industry: string
  description: string
  admin: CompanyAdmin | null
  createdAt: string
  updatedAt: string
}

export type GoogleDriveConnection = {
  id: string
  status: 'CONNECTED'
  googleAccountEmail: string | null
  scopes: string[]
  connectedAt: string
  lastErrorCode: string | null
}

export type GoogleDriveStatus = {
  connected: boolean
  connection: GoogleDriveConnection | null
}

export type DiagnosticStatus = 'DRAFT' | 'IN_PROGRESS' | 'COMPLETED'
export type SWOTType = 'STRENGTH' | 'WEAKNESS' | 'OPPORTUNITY' | 'THREAT'
export type Level = 'LOW' | 'MEDIUM' | 'HIGH'

export type SWOTItem = {
  id: string
  swotId: string
  type: SWOTType
  description: string
  priority?: Level | null
  impact?: Level | null
  createdAt: string
}

export type Diagnostic = {
  id: string
  companyId: string
  title: string
  description: string
  status: DiagnosticStatus
  createdById: string
  createdAt: string
  updatedAt: string
  company: Pick<Company, 'id' | 'name'>
  createdBy: User
  swotAnalysis: { id: string; diagnosticId: string; createdAt: string; updatedAt: string; items: SWOTItem[] } | null
}

export type AIRecommendation = { title: string; description: string; priority: Level; expectedImpact: string; suggestedAction: string }
/** Evidencia de una inferencia ya resuelta contra la matriz: lo que se lee es "Debilidad: X", nunca el
 *  id interno del factor. `evidenceIds` se conserva solo para poder llevar la lectura al factor. */
export type AIFindingEvidence = { type: SWOTType; description: string }
export type AIFinding = { finding: string; basis: 'FACT' | 'INFERENCE'; evidenceIds: string[]; evidence: AIFindingEvidence[]; interpretation?: string }
export type AIAnalysis = {
  id: string
  diagnosticId: string
  executiveSummary: string
  diagnosis: string
  keyFindings: AIFinding[]
  foStrategies: string[]
  doStrategies: string[]
  faStrategies: string[]
  daStrategies: string[]
  priorityRisks: string[]
  priorityOpportunities: string[]
  recommendations: AIRecommendation[]
  /** Verdad si esta lectura se generó con la matriz DOFA que hay ahora. En false se corresponde a una
   *  versión anterior y hay que regenerarla antes de seguir usándola. */
  stale: boolean
  createdAt: string
  updatedAt: string
}

export type RecommendationStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED'
export type CrossType = 'FO' | 'DO' | 'FA' | 'DA'
export type CrossOrigin = 'USER' | 'AI' | 'BOTH'
export type CrossAnalysis = {
  relevance: string
  strategy: string
  expectedImpact: string
  priority: Level
  risks: string[]
  opportunities: string[]
  recommendation: string
}
export type StrategicCross = {
  id: string
  diagnosticId: string
  crossType: CrossType
  origin: CrossOrigin
  factor1: SWOTItem
  factor2: SWOTItem
  strategy: string | null
  /** Decisión tomada sobre la estrategia del cruce en Checky. `null` = todavía no decidida. */
  strategyStatus: CheckySuggestionStatus | null
  aiAnalysis: CrossAnalysis | null
  priority: Level | null
  createdById: string
  createdAt: string
  updatedAt: string
}
export type WeightingLevel = 'MUY_BAJO' | 'BAJO' | 'MEDIO' | 'ALTO' | 'MUY_ALTO'
export type CrossWeightingCriterion = 'impactoEstrategico' | 'viabilidad' | 'urgencia' | 'sinergiaInterna' | 'impactoReputacional'
export type CrossWeightingCriteria = Record<CrossWeightingCriterion, WeightingLevel>
export type CrossWeighting = {
  id: string
  crossId: string
  impactoEstrategico: WeightingLevel
  viabilidad: WeightingLevel
  urgencia: WeightingLevel
  sinergiaInterna: WeightingLevel
  impactoReputacional: WeightingLevel
  weightedScore: number
  createdById: string
  createdAt: string
  updatedAt: string
}
/** Fuentes de una estrategia consolidada. */
export type StrategySource = 'AI_ANALYSIS' | 'STRATEGIC_CROSS' | 'CHECKY'
/** Las tres fuentes se valoran con PUT /diagnostics/:id/strategies/weighting; la del cruce se
 *  guarda en StrategicCrossWeighting, la misma fila que usa la matriz DOFA. */
export type WeightableStrategySource = 'AI_ANALYSIS' | 'CHECKY' | 'STRATEGIC_CROSS'
/** Banda que clasifica el backend. El frontend solo la lee para elegir el color. */
export type StrategyBand = 'INMEDIATA' | 'CORTO_PLAZO' | 'MEDIANO_PLAZO' | 'LARGO_PLAZO'
export type StrategyFactorRef = { id: string; type: SWOTType; description: string }
/** Ponderación tal como la entrega el backend: los cinco niveles, el ponderado y su banda. */
export type StrategyWeighting = CrossWeightingCriteria & { weightedScore: number; weightingBand: StrategyBand }
export type DiagnosticStrategy = {
  id: string
  title: string
  description: string
  source: StrategySource
  crossId: string | null
  crossType: CrossType | null
  origin: CrossOrigin | null
  factor1: StrategyFactorRef | null
  factor2: StrategyFactorRef | null
  weighting: StrategyWeighting | null
  weightedScore: number | null
  weightingBand: StrategyBand | null
  /** Plan de acción asociado a esta estrategia, con sus tareas. Lo devuelve el GET de estrategias. */
  actionPlan: StrategyTaskPlan | null
}

export type StrategicObjectiveStatus = 'DRAFT' | 'APPROVED'
export type StrategicObjectiveOrigin = 'MANUAL' | 'CHECKY'
export type StrategicObjectiveStrategySource = 'AI_ANALYSIS' | 'CHECKY' | 'STRATEGIC_CROSS'
export type StrategicObjectiveIndicator = {
  id: string
  objectiveId: string
  name: string | null
  description?: string | null
  frequency?: string | null
  formula?: string | null
  dataSource?: string | null
  unit: string | null
  reportResponsible?: Pick<User, 'id' | 'name' | 'email' | 'isActive'> | null
  monitorResponsible?: Pick<User, 'id' | 'name' | 'email' | 'isActive'> | null
  reportResponsibleId?: string | null
  monitorResponsibleId?: string | null
  greenThreshold?: string | null
  yellowThreshold?: string | null
  redThreshold?: string | null
  baselineValue: string | null
  targetValue: string | null
  measurementMethod: string | null
  deadline: string | null
  createdAt: string
  updatedAt: string
}
export type StrategicObjectiveStrategy = {
  id: string
  objectiveId: string
  source: StrategicObjectiveStrategySource
  sourceRef: string
  strategyTitle: string
  strategyDescription: string
  weightedScore: number
  weightingBand: StrategyBand
  linkedBy: Pick<User, 'id' | 'name' | 'email'>
  linkedAt: string
}
export type StrategicObjective = {
  id: string
  diagnosticId: string
  title: string
  statement: string
  specificCriteria: string | null
  measurableCriteria: string | null
  achievableCriteria: string | null
  relevantCriteria: string | null
  timeBoundCriteria: string | null
  status: StrategicObjectiveStatus
  origin: StrategicObjectiveOrigin
  createdBy: Pick<User, 'id' | 'name' | 'email'>
  indicators: StrategicObjectiveIndicator[]
  /** Compatibility alias for clients that only understand one indicator. */
  indicator: StrategicObjectiveIndicator | null
  strategies: StrategicObjectiveStrategy[]
  createdAt: string
  updatedAt: string
}
export type StrategicObjectiveSuggestion = {
  id: string
  title: string
  statement: string
  specificCriteria: string | null
  measurableCriteria: string | null
  achievableCriteria: string | null
  relevantCriteria: string | null
  timeBoundCriteria: string | null
  indicator: StrategicObjectiveIndicator | null
  origin: 'CHECKY'
  strategyRefs: string[]
  missingInformation: string[]
  pendingFields: string[]
  strategies: Array<Pick<DiagnosticStrategy, 'id' | 'source' | 'title' | 'description' | 'weightedScore' | 'weightingBand'> & { sourceRef: string }>
}
/** Persisted Checky proposal contract for the SMART collaboration flow. */
export type StrategicObjectiveSuggestionPayload = {
  title: string
  statement: string
  specificCriteria: string | null
  measurableCriteria: string | null
  achievableCriteria: string | null
  relevantCriteria: string | null
  timeBoundCriteria: string | null
  indicators?: Array<{
    name: string | null
    description?: string | null
    frequency?: string | null
    formula?: string | null
    dataSource?: string | null
    unit: string | null
    reportResponsibleId?: string | null
    monitorResponsibleId?: string | null
    greenThreshold?: string | null
    yellowThreshold?: string | null
    redThreshold?: string | null
    baselineValue: string | null
    targetValue: string | null
    measurementMethod: string | null
    deadline: string | null
  }>
  /** Compatibility alias for persisted proposals created before multi-indicator support. */
  indicator?: {
    name: string | null
    description?: string | null
    frequency?: string | null
    formula?: string | null
    dataSource?: string | null
    unit: string | null
    reportResponsibleId?: string | null
    monitorResponsibleId?: string | null
    greenThreshold?: string | null
    yellowThreshold?: string | null
    redThreshold?: string | null
    baselineValue: string | null
    targetValue: string | null
    measurementMethod: string | null
    deadline: string | null
  } | null
}
export type StrategicObjectiveSuggestionRecord = {
  id: string
  diagnosticId: string
  requestedBy: Pick<User, 'id' | 'name' | 'email'>
  requestedById: string
  originalPayload: StrategicObjectiveSuggestionPayload
  editablePayload: StrategicObjectiveSuggestionPayload
  strategyRefs: string[]
  dedupeKey: string
  status: CheckySuggestionStatus
  decisionNote: string | null
  acceptedObjectiveId: string | null
  decidedAt: string | null
  createdAt: string
  updatedAt: string
}
export type StrategicObjectiveSuggestionCard = StrategicObjectiveSuggestionRecord & {
  title: string
  statement: string
  specificCriteria: string | null
  measurableCriteria: string | null
  achievableCriteria: string | null
  relevantCriteria: string | null
  timeBoundCriteria: string | null
  indicators: NonNullable<StrategicObjectiveSuggestionPayload['indicators']>
  indicator: StrategicObjectiveSuggestionPayload['indicator']
  origin: 'CHECKY'
  missingInformation: string[]
  pendingFields: string[]
  strategies: Array<Pick<DiagnosticStrategy, 'id' | 'source' | 'title' | 'description' | 'weightedScore' | 'weightingBand'> & { sourceRef: string }>
}
export type StrategyTaskPlan = {
  id: string
  strategySource: string | null
  strategySourceRef: string | null
  strategyTitle: string | null
  strategyDescription: string | null
  items: Array<{
    id: string
    title: string
    status: ActionItemStatus
    responsibleId: string | null
    responsible: Pick<User, 'id' | 'name' | 'isActive'> | null
    dueDate: string | null
    ticket: { id: string; status: TicketStatus } | null
  }>
}
export type StrategyWeightingResponse = { source: WeightableStrategySource; sourceRef: string } & StrategyWeighting

export type CheckyMessageRole = 'USER' | 'CHECKY'
export type CheckyFindingBasis = 'FACT' | 'INFERENCE'
export type CheckySuggestionStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED'
export type CheckyCategory =
  | 'REVIEW_ASPECTS'
  | 'MISSING_CROSSES'
  | 'UNRELATED_FACTORS'
  | 'STRENGTHEN_STRATEGIES'
  | 'STRATEGIC_RISKS'
  | 'MISSED_OPPORTUNITIES'
  | 'INFO_TO_COMPLEMENT'
  | 'NEXT_STEPS'

export type CheckySession = {
  id: string
  diagnosticId: string
  title: string | null
  createdById: string
  createdAt: string
  updatedAt: string
}

export type CheckyResolutionReferences = {
  factors: Array<{ id: string; type: SWOTType; description: string; updatedAt: string }>
  crosses: Array<{ id: string; crossType: CrossType; strategy: string | null; updatedAt: string; factor1: { id: string; type: SWOTType; description: string }; factor2: { id: string; type: SWOTType; description: string } }>
  objectives: Array<{ id: string; title: string; status: 'DRAFT' | 'APPROVED'; updatedAt: string }>
  indicators: Array<{ id: string; objectiveId: string; name: string | null; targetValue: string | null; deadline: string | null; updatedAt: string }>
}

export type CheckyResolutionReferenceIds = {
  factorIds: string[]
  crossIds: string[]
  objectiveIds: string[]
  indicatorIds: string[]
}

export type CheckyResolution = {
  id: string
  decision: 'CONFIRMED'
  note: string | null
  reviewedReferences: CheckyResolutionReferences
  actor: Pick<User, 'id' | 'name' | 'email'>
  createdAt: string
}

export type CheckyMessage = {
  id: string
  sessionId: string
  role: CheckyMessageRole
  content: string
  category: CheckyCategory | null
  basis: CheckyFindingBasis | null
  evidenceIds: string[]
  insufficientData: boolean
  missingInformation: string[]
  status: CheckySuggestionStatus | null
  decisionNote: string | null
  suggestedStrategyTitle: string | null
  suggestedStrategyDescription: string | null
  resolution?: CheckyResolution | null
  createdAt: string
}

export type ActionPlanStatus = 'DRAFT' | 'ACTIVE' | 'COMPLETED'
export type ActionItemStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'

export type Recommendation = {
  id: string
  diagnosticId: string
  title: string
  description: string
  priority: Level
  expectedImpact: string
  suggestedAction: string
  status: RecommendationStatus
  createdAt: string
  updatedAt: string
}

export type ActionItem = {
  id: string
  actionPlanId: string
  recommendationId: string | null
  title: string
  description: string
  priority: Level
  status: ActionItemStatus
  responsibleId: string | null
  dueDate: string | null
  createdAt: string
  updatedAt: string
  recommendation: Pick<Recommendation, 'id' | 'title' | 'priority' | 'status'> | null
  responsible: User | null
  ticket?: { id: string } | null
}

export type ActionPlan = {
  id: string
  diagnosticId: string
  title: string
  description: string
  status: ActionPlanStatus
  strategySource: string | null
  strategySourceRef: string | null
  strategyTitle: string | null
  strategyDescription: string | null
  createdBy: User
  createdAt: string
  updatedAt: string
  items: ActionItem[]
}

export type Ticket = {
  id: string
  title: string
  description: string
  status: TicketStatus
  priority: TicketPriority
  actionItemId?: string | null
  auditCorrectiveActionId?: string | null
  dueDate?: string | null
  createdAt: string
  updatedAt: string
  createdBy: User
  assignedTo: User | null
  actionItem?: {
    id: string
    responsibleId?: string | null
    actionPlan: Pick<ActionPlan, 'id' | 'title' | 'strategySource' | 'strategySourceRef' | 'strategyTitle' | 'strategyDescription'>
  } | null
  auditCorrectiveAction?: {
    id: string
    title: string
    findingId: string
    finding: { id: string; title: string; auditId: string }
  } | null
  /** Ciclo de aprobación que originó este ticket (0 o 1, porque RiskApproval.ticketId es único). */
  riskApprovals?: Array<{ id: string; riskId: string; risk: { id: string; code: string | null; name: string; processId: string } }>
  /** Solicitud recién creada durante un guardado; no representa todavía al responsable confirmado. */
  assignmentApproval?: TicketAssignmentApproval | null
  saveMessage?: string
}

export type TicketAssignmentApprovalStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED' | 'SUPERSEDED'
export type TicketAssignmentApprovalSource = 'DIRECT' | 'ACTION_ITEM' | 'STRATEGY_TASK' | 'RISK_APPROVAL'
export type TicketAssignmentApproval = {
  id: string
  ticketId: string | null
  status: TicketAssignmentApprovalStatus
  source: TicketAssignmentApprovalSource
  riskApprovalId: string | null
  comment: string | null
  createdAt: string
  decidedAt: string | null
  updatedAt: string
  requestedBy: User
  proposedAssignee: User
  previousAssignee: User | null
  decidedBy: User | null
  ticket: Pick<Ticket, 'id' | 'title' | 'status' | 'priority' | 'assignedTo'> & {
    actionItemId: string | null
  } | null
}

/**
 * PDF de evidencia adjunto al ticket de una actividad de mitigación. El archivo vive en el
 * directorio privado del servidor: aquí solo hay metadatos y la descarga pasa por el endpoint
 * autenticado (`storedName` nunca sale de la API).
 */
export type TicketEvidence = {
  id: string
  ticketId: string
  filename: string
  mimeType: string
  size: number
  createdAt: string
  uploadedBy: Pick<User, 'id' | 'name' | 'isActive'>
  ticket: Pick<Ticket, 'id' | 'title'> | null
}

export type TicketDriveReference = {
  id: string
  ticketId: string
  driveFileId: string
  filename: string
  mimeType: string
  size: number | null
  driveUrl: string | null
  createdAt: string
  updatedAt: string
  createdBy: Pick<User, 'id' | 'name' | 'isActive'>
}

export type TicketHistoryChange = { field: string; label: string; previousValue: string | boolean | number | null; newValue: string | boolean | number | null }
export type TicketHistoryEvent = {
  id: string
  ticketId: string | null
  eventType: TicketAuditEventType
  summary: string
  actorId: string | null
  actor: Pick<User, 'id' | 'name' | 'isActive'> | null
  actorName: string | null
  actorEmail: string | null
  ticketTitle?: string | null
  occurredAt: string
  changes: TicketHistoryChange[]
  metadata: Record<string, unknown> | null
  ticket?: Pick<Ticket, 'id' | 'title' | 'status' | 'priority'>
}

/**
 * Actividad del plan de mitigación de un riesgo: un ítem de un plan de acción vinculado al riesgo
 * (ActionPlan.riskId), con su ticket asociado para abrir el detalle desde el panel de riesgos.
 */
export type MitigationActivity = {
  id: string
  title: string
  description: string
  status: ActionItemStatus
  dueDate: string | null
  responsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  ticket: { id: string; status: TicketStatus } | null
  createdAt: string
}

export type ProcessType = 'STRATEGIC' | 'MISSIONAL' | 'SUPPORT'
/** Estado que guarda el backend. El mapa pinta su equivalente visual con ProcessStatus de la tarjeta. */
export type ProcessState = 'ACTIVE' | 'INACTIVE'

export type Process = {
  id: string
  companyId: string
  name: string
  code: string | null
  type: ProcessType
  version: string | null
  frequency: string | null
  organizationalArea: string | null
  supervision: string | null
  executionType: string | null
  objective: string
  description: string | null
  status: ProcessState
  thirdPartyProvided: boolean
  critical: boolean
  affectsAccounting: boolean
  personalData: boolean
  responsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  indicators?: ProcessIndicator[]
  kpis?: ProcessKpi[]
  createdAt: string
  updatedAt: string
}

export type ProcessIndicator = {
  id: string
  processId: string
  name: string
  description: string
  frequency: string
  target: string
  formula: string
  dataSource: string
  unit: string
  reportResponsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  monitorResponsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  greenThreshold: string | null
  yellowThreshold: string | null
  redThreshold: string | null
  baselineValue: string | null
  measurementMethod: string | null
  deadline: string | null
  createdAt: string
  updatedAt: string
}

export type ProcessChangeValue = string | boolean | number | null
export type ProcessChangeItem = {
  field: string
  label: string
  previousValue: ProcessChangeValue
  newValue: ProcessChangeValue
}
export type ProcessChange = {
  id: string
  processId: string
  processName: string
  version: string
  action: 'CREATED' | 'UPDATED'
  changedBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  changedByName: string | null
  changedByEmail: string | null
  changedAt: string
  changes: ProcessChangeItem[]
}

// Historial del ciclo de vida de un riesgo (RiskAuditEvent). La API es cerrada: el backend solo
// emite estos tipos de evento y solo admite filtrar por ellos (append-only, sin escritura).
export type RiskAuditEventType =
  | 'RISK_CREATED'
  | 'RISK_UPDATED'
  | 'CONTROL_CREATED'
  | 'CONTROL_UPDATED'
  | 'CONTROL_DELETED'
  | 'EVIDENCE_CREATED'
  | 'EVIDENCE_UPDATED'
  | 'EVIDENCE_DELETED'
  | 'APPROVAL_REQUESTED'
  | 'APPROVAL_DECIDED'
  | 'APPROVAL_OUTDATED'
  | 'TICKET_CREATED'
  | 'TICKET_STATUS_CHANGED'

export type RiskAuditMetadata = {
  approvalId?: string
  ticketId?: string
  controlId?: string
  evidenceId?: string
  decision?: 'APPROVED' | 'REJECTED'
  comment?: string
  previousStatus?: string
  status?: string
}

export type RiskAuditEvent = {
  id: string
  riskId: string
  eventType: RiskAuditEventType
  summary: string
  actorId: string | null
  actor: Pick<User, 'id' | 'name' | 'isActive'> | null
  actorName: string | null
  actorEmail: string | null
  occurredAt: string
  changes: ProcessChangeItem[]
  metadata: RiskAuditMetadata | null
}

export type ProcessKpi = {
  id: string
  processId: string
  companyId: string
  name: string
  description: string
  frequency: string
  target: string
  formula: string
  dataSource: string
  unit: string
  reportResponsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  monitorResponsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  greenThreshold: string | null
  yellowThreshold: string | null
  redThreshold: string | null
  createdAt: string
  updatedAt: string
}

// Estados documentales del procedimiento, espejo de ProcedureStatus. Solo DRAFT es editable;
// APPROVED se conserva siempre en el historial de versiones.
export type ProcedureStatus = 'DRAFT' | 'IN_REVIEW' | 'APPROVED' | 'OBSOLETE'

export type ProcedureHistoryAction = 'CREATED' | 'UPDATED' | 'STATUS_CHANGED'

export type ProcedureStep = {
  id: string
  procedureId: string
  position: number
  title: string
  instruction: string
  criteria: string | null
  inputs: string | null
  outputs: string | null
  responsibleIds: string[]
  responsibles: Pick<User, 'id' | 'name' | 'isActive'>[]
  createdAt: string
  updatedAt: string
}

export type ProcedureIndicator = {
  id: string
  procedureId: string
  name: string
  description: string
  frequency: string
  target: string
  formula: string
  dataSource: string
  unit: string
  unitCustom: string | null
  numerator: string | null
  denominator: string | null
  reportResponsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  monitorResponsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  greenThreshold: string | null
  yellowThreshold: string | null
  redThreshold: string | null
  baselineValue: string | null
  measurementMethod: string | null
  deadline: string | null
  createdAt: string
  updatedAt: string
}

export type Procedure = {
  id: string
  processId: string
  companyId: string
  code: string
  name: string
  objective: string
  scope: string
  description: string | null
  responsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  steps: ProcedureStep[]
  indicators: ProcedureIndicator[]
  kpis: ProcessKpi[]
  status: ProcedureStatus
  version: string
  createdAt: string
  updatedAt: string
}

// Historial append-only de versiones del procedimiento: solo lo escribe el backend y solo se lee.
export type ProcedureVersion = {
  id: string
  procedureId: string
  version: string
  status: ProcedureStatus
  action: ProcedureHistoryAction
  changes: ProcessChangeItem[]
  snapshot: Record<string, unknown> | null
  changedById: string | null
  changedBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  changedByName: string | null
  changedByEmail: string | null
  changedAt: string
}

// ---- Módulo Auditorías de calidad (Trazabilidad y Control / Seguimiento y evidencia) ----
// No confundir con RiskAuditEvent (auditoría del sistema del ciclo de vida de un riesgo).

export type AuditStatus = 'PLANNED' | 'IN_PROGRESS' | 'CLOSED' | 'CANCELLED'
export type AuditKind = 'Interna' | 'Externa' | 'Mixta'
export type AuditFindingType = 'NONCONFORMITY' | 'OBSERVATION' | 'OPPORTUNITY'
export type AuditFindingSeverity = 'CRITICAL' | 'MAJOR' | 'MINOR'
export type AuditFindingStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'VERIFIED'
export type AuditChecklistResult = 'PENDING' | 'CONFORM' | 'NON_CONFORM' | 'OPPORTUNITY' | 'OBSERVATION' | 'NOT_APPLICABLE'
export type AuditCorrectiveActionStatus = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
export type AuditCorrectiveActionPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
export type AuditImmediateCorrectionStatus = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
export type AuditRootCauseAnalysisMethod = 'MANUAL' | 'FIVE_WHYS' | 'ISHIKAWA'
export type AuditRootCauseAnalysisStatus = 'DRAFT' | 'CONFIRMED'
export type AuditRootCauseOrigin = 'MANUAL' | 'CHECKY'
export type AuditRootCauseStatus = 'POTENTIAL' | 'CONFIRMED' | 'DISCARDED'
export type AuditCheckySuggestionKind = 'ROOT_CAUSE' | 'ROOT_CAUSE_ANALYSIS' | 'CORRECTIVE_ACTION'
export type AuditEventType =
  | 'AUDIT_CREATED'
  | 'AUDIT_UPDATED'
  | 'STATUS_CHANGED'
  | 'FINDING_CREATED'
  | 'FINDING_UPDATED'
  | 'FINDING_STATUS_CHANGED'
  | 'FINDING_DELETED'
  | 'EVIDENCE_CREATED'
  | 'EVIDENCE_UPDATED'
  | 'EVIDENCE_DELETED'
  | 'AUDIT_RELATIONS_UPDATED'
  | 'CHECKLIST_CREATED'
  | 'CHECKLIST_UPDATED'
  | 'CHECKLIST_DELETED'
  | 'CHECKLIST_ITEM_CREATED'
  | 'CHECKLIST_ITEM_UPDATED'
  | 'CHECKLIST_ITEM_DELETED'
  | 'EVIDENCE_FILE_CREATED'
  | 'EVIDENCE_FILE_DELETED'
  | 'EVIDENCE_FILE_STORAGE_READY'
  | 'EVIDENCE_FILE_STORAGE_FAILED'
  | 'EVIDENCE_FILE_DELETE_PENDING'
  | 'ACTION_CREATED'
   | 'ACTION_UPDATED'
   | 'ACTION_STATUS_CHANGED'
   | 'ACTION_PROGRESS_ADDED'
   | 'TEAM_MEMBER_ASSIGNED'
   | 'TEAM_MEMBER_UPDATED'
   | 'TEAM_MEMBER_REMOVED'
   | 'INDEPENDENCE_EVALUATED'
   | 'AUDIT_PLAN_ACTIVITY_EXECUTION_STARTED'
   | 'AUDIT_PLAN_ACTIVITY_EXECUTION_UPDATED'
   | 'AUDIT_PLAN_ACTIVITY_EXECUTION_COMPLETED'
   | 'AUDIT_PLAN_ACTIVITY_EXECUTION_CANCELLED'
   | 'AUDIT_PLAN_ACTIVITY_RESOURCE_LINKED'
   | 'AUDIT_PLAN_ACTIVITY_RESOURCE_UNLINKED'
   | 'IMMEDIATE_CORRECTION_CREATED'
   | 'IMMEDIATE_CORRECTION_UPDATED'
   | 'IMMEDIATE_CORRECTION_STATUS_CHANGED'
   | 'ROOT_CAUSE_ANALYSIS_CREATED'
   | 'ROOT_CAUSE_ANALYSIS_UPDATED'
   | 'ROOT_CAUSE_ANALYSIS_STATUS_CHANGED'
   | 'ROOT_CAUSE_CREATED'
   | 'ROOT_CAUSE_UPDATED'
   | 'ROOT_CAUSE_STATUS_CHANGED'
   | 'ROOT_CAUSE_FIVE_WHY_STEP_CREATED'
   | 'ROOT_CAUSE_FIVE_WHY_STEP_UPDATED'
   | 'ROOT_CAUSE_FIVE_WHY_STEP_DELETED'
   | 'CORRECTIVE_ACTION_CAUSE_LINKED'
   | 'CORRECTIVE_ACTION_CAUSE_UNLINKED'
   | 'EFFICACY_EVALUATION_CREATED'
   | 'EFFICACY_EVALUATION_UPDATED'
   | 'EFFICACY_EVALUATION_PROGRESS_ADDED'
   | 'EFFICACY_EVALUATION_STARTED'
   | 'EFFICACY_EVALUATION_COMPLETED'
   | 'EFFICACY_EVALUATION_CANCELLED'
   | 'EFFICACY_EVALUATION_EVIDENCE_LINKED'
   | 'EFFICACY_EVALUATION_EVIDENCE_UNLINKED'

export type AuditFinding = {
  id: string
  auditId: string
  title: string
  description: string
  type: AuditFindingType
  severity: AuditFindingSeverity
  status: AuditFindingStatus
  dueDate: string | null
  responsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  resolution: string | null
  verifiedBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  verifiedAt: string | null
  itemId: string | null
  item: { id: string; description: string; checklistId: string } | null
  processId: string | null
  process: Pick<Process, 'id' | 'name' | 'code'> | null
  procedureId: string | null
  procedure: Pick<Procedure, 'id' | 'code' | 'name'> | null
  efficacyVerification: string | null
  efficacyVerifiedBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  efficacyVerifiedAt: string | null
  efficacyEvaluations?: AuditEfficacyEvaluation[]
  actions?: AuditCorrectiveAction[]
  createdAt: string
  updatedAt: string
}

export type AuditActionProgressEntry = {
  id: string
  actionId: string
  note: string
  activities?: string | null
  results?: string | null
  difficulties?: string | null
  pendingActivities?: string | null
  observations?: string | null
  percent: number | null
  createdBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  createdAt: string
}

export type AuditCheckySuggestionCriterionPayload = {
  type: AuditActionAcceptanceCriterionType
  description: string
  expectedResult: string
  required: boolean
}

export type AuditCheckySuggestionPayload = {
  kind: AuditCheckySuggestionKind
  acceptanceCriteria?: AuditCheckySuggestionCriterionPayload[]
  causeIds?: string[]
  methodology?: AuditEfficacyMethodology | null
  observationPeriod?: string | null
  [key: string]: unknown
}

export type AuditCheckySuggestion = {
  id: string
  auditId: string
  findingId: string
  kind: AuditCheckySuggestionKind
  originalPayload: AuditCheckySuggestionPayload
  editablePayload: AuditCheckySuggestionPayload
  evidenceIds: string[]
  status: CheckySuggestionStatus
  decisionNote: string | null
  decidedAt: string | null
  requestedBy: Pick<User, 'id' | 'name' | 'isActive'>
  acceptedRootCause: { id: string; analysisId: string; findingId: string; status: AuditRootCauseStatus } | null
  acceptedAnalysis: { id: string; findingId: string; methodology: AuditRootCauseAnalysisMethod; status: AuditRootCauseAnalysisStatus } | null
  acceptedAction: { id: string; findingId: string; title: string; status: AuditCorrectiveActionStatus } | null
  createdAt: string
  updatedAt: string
}

export type AuditActionAcceptanceCriterionType = 'IMPLEMENTATION' | 'EFFECTIVENESS'
export type AuditActionAcceptanceCriterion = {
  id: string
  actionId: string
  type: AuditActionAcceptanceCriterionType
  description: string
  expectedResult: string
  required: boolean
  isMet: boolean
  observations: string | null
  completedAt: string | null
  completedBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  createdBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  createdAt: string
  updatedAt: string
}

export type AuditEfficacyEvaluationStatus = 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
export type AuditEfficacyOutcome = 'PENDING' | 'EFFECTIVE' | 'PARTIALLY_EFFECTIVE' | 'INEFFECTIVE'
export type AuditEfficacyMethodology = 'DOCUMENTARY_SAMPLING' | 'INDICATOR_MONITORING' | 'DIRECT_OBSERVATION' | 'INTERVIEWS' | 'RECORD_REVIEW' | 'FOLLOW_UP_AUDIT' | 'OTHER'

export type AuditEfficacyCriterionResult = {
  id: string
  evaluationId: string
  criterionId: string
  description: string
  expectedResult: string
  required: boolean
  resultObtained: string | null
  measuredValue: string | null
  measurementUnit: string | null
  sampleSize: number | null
  isMet: boolean | null
  observations: string | null
  evaluatedBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  evaluatedAt: string | null
  sourceCriterion?: Pick<AuditActionAcceptanceCriterion, 'id' | 'type' | 'description' | 'expectedResult' | 'required'>
  createdAt: string
  updatedAt: string
}

export type AuditEfficacyEvaluationProgress = {
  id: string
  evaluationId: string
  note: string
  results: string | null
  difficulties: string | null
  pendingActivities: string | null
  percent: number | null
  createdBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  createdAt: string
}

export type AuditEfficacyEvaluation = {
  id: string
  auditId: string
  findingId: string
  actionId: string
  action?: Pick<AuditCorrectiveAction, 'id' | 'findingId' | 'title' | 'status' | 'workflowVersion'>
  finding?: Pick<AuditFinding, 'id' | 'auditId' | 'title' | 'status'>
  status: AuditEfficacyEvaluationStatus
  outcome: AuditEfficacyOutcome
  responsible: Pick<User, 'id' | 'name' | 'isActive'>
  scheduledDate: string | null
  methodology: AuditEfficacyMethodology
  methodologyOther: string | null
  observationPeriod: string | null
  observationStartDate: string | null
  observationEndDate: string | null
  scope: string
  observations: string | null
  conclusion: string | null
  recurrenceDetected: boolean
  recurrenceDescription: string | null
  recurrenceIdentifiedAt: string | null
  startedAt: string | null
  completedAt: string | null
  completedBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  createdBy: Pick<User, 'id' | 'name' | 'isActive'>
  criteria: AuditEfficacyCriterionResult[]
  progress: AuditEfficacyEvaluationProgress[]
  evidences: AuditEvidence[]
  evidenceFiles: Pick<AuditEvidenceFile, 'id' | 'auditId' | 'findingId' | 'actionId' | 'itemId' | 'filename' | 'mimeType' | 'size' | 'storageProvider' | 'storageState' | 'createdAt'>[]
  createdAt: string
  updatedAt: string
}

export type AuditCorrectiveAction = {
  id: string
  findingId: string
  title: string
  description: string
  objective?: string | null
  implementationPlan?: string | null
  resources?: string | null
  observations?: string | null
  responsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  priority: AuditCorrectiveActionPriority
  status: AuditCorrectiveActionStatus
  required: boolean
  evidenceRequired?: boolean
  progressPercent?: number
  workflowVersion?: number
  efficacyEvaluationId?: string | null
  dueDate: string | null
  completedAt: string | null
  progress: AuditActionProgressEntry[]
  acceptanceCriteria?: AuditActionAcceptanceCriterion[]
  evidences?: AuditEvidence[]
  evidenceFiles?: Pick<AuditEvidenceFile, 'id' | 'storageState'>[]
  ticket?: { id: string; title: string; description: string; status: TicketStatus; priority: TicketPriority; dueDate: string | null; assignedToId: string | null; assignedTo: Pick<User, 'id' | 'name' | 'isActive'> | null; updatedAt: string } | null
  createdAt: string
  updatedAt: string
}

export type AuditChecklistItem = {
  id: string
  checklistId: string
  position: number
  description: string
  criteria: string
  result: AuditChecklistResult
  observations: string | null
  required: boolean
  createdAt: string
  updatedAt: string
}

export type AuditChecklist = {
  id: string
  auditId: string
  name: string
  items: AuditChecklistItem[]
  progress?: { total: number; completed: number; requiredPending: number }
  createdAt: string
  updatedAt: string
}

export type AuditEvidenceFile = {
  id: string
  auditId: string
  findingId: string | null
  actionId: string | null
  itemId: string | null
  filename: string
  mimeType: string
  size: number
  storageProvider: 'LOCAL' | 'R2' | 'GOOGLE_DRIVE'
  storageState: 'PENDING' | 'READY' | 'DELETE_PENDING' | 'FAILED'
  uploadedBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  createdAt: string
}

export type AuditImmediateCorrection = {
  id: string
  findingId: string
  description: string
  containmentMeasures: string | null
  consequencesIdentified: string | null
  consequencesTreatment: string | null
  responsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  plannedDate: string | null
  executedAt: string | null
  status: AuditImmediateCorrectionStatus
  observations: string | null
  createdBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  createdAt: string
  updatedAt: string
}

export type AuditRootCause = {
  id: string
  analysisId: string
  findingId: string
  status: AuditRootCauseStatus
  description: string
  justification: string | null
  supportingEvidence: string | null
  ishikawaCategory: string | null
  position: number
  createdBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  confirmedBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  confirmedAt: string | null
  createdAt: string
  updatedAt: string
}

export type AuditRootCauseEligible = AuditRootCause & {
  analysis: Pick<AuditRootCauseAnalysis, 'id' | 'findingId' | 'methodology' | 'status' | 'origin' | 'problemDescription'>
}

export type AuditRootCauseActionAssociation = {
  id: string
  findingId: string
  actionId: string
  causeId: string
  isActive: boolean
  linkedAt: string
  linkedBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  removedAt: string | null
  removedBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  cause: AuditRootCauseEligible
  action: Pick<AuditCorrectiveAction, 'id' | 'findingId' | 'title' | 'status' | 'responsible'>
}

export type AuditRootCauseFiveWhyStep = {
  id: string
  analysisId: string
  sequence: number
  question: string
  answer: string
  createdAt: string
  updatedAt: string
}

export type AuditRootCauseAnalysis = {
  id: string
  findingId: string
  methodology: AuditRootCauseAnalysisMethod
  status: AuditRootCauseAnalysisStatus
  origin: AuditRootCauseOrigin
  problemDescription: string
  responsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  createdBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  confirmedBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  confirmedAt: string | null
  causes: AuditRootCause[]
  fiveWhySteps: AuditRootCauseFiveWhyStep[]
  createdAt: string
  updatedAt: string
}

export type EvidenceStorageOperationStatus = 'PENDING' | 'IN_PROGRESS' | 'SUCCEEDED' | 'RETRYABLE' | 'FAILED' | 'CANCELLED'

export type EvidenceStorageOperation = {
  id: string
  auditId: string
  evidenceFileId: string | null
  operationType: 'UPLOAD' | 'FILE_DELETE' | 'AUDIT_DELETE'
  status: EvidenceStorageOperationStatus
  attemptCount: number
  nextAttemptAt: string | null
  lastAttemptAt: string | null
  lastErrorCode: string | null
  createdAt: string
  updatedAt: string
}

export type AuditEvidence = {
  id: string
  auditId: string
  findingId: string | null
  actionId?: string | null
  name: string
  description: string
  url: string
  createdAt: string
  updatedAt: string
}

export type Audit = {
  id: string
  processId: string
  auditProgramId: string | null
  companyId: string
  process: Pick<Process, 'id' | 'name' | 'code'>
  code: string
  title: string
  auditType: AuditKind | string | null
  scope: string
  objectives: string | null
  criteria: string
  status: AuditStatus
  plannedDate: string | null
  plannedEndDate: string | null
  startDate: string | null
  endDate: string | null
  summary: string | null
  leadAuditor: Pick<User, 'id' | 'name' | 'isActive'> | null
  responsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  findings: AuditFinding[]
  evidences: AuditEvidence[]
  relatedProcesses?: Pick<Process, 'id' | 'name' | 'code' | 'companyId'>[]
  procedures?: Pick<Procedure, 'id' | 'code' | 'name' | 'processId'>[]
  checklists?: AuditChecklist[]
  checklistProgress?: { total: number; completed: number; requiredPending: number }
  evidenceFiles?: AuditEvidenceFile[]
  indicators?: {
    findings: number
    openFindings: number
    checklistTotal: number
    checklistRequiredPending: number
    openRequiredActions: number
  }
  createdAt: string
  updatedAt: string
}

export type AuditFollowUpStatus = 'ENABLED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
export type AuditFollowUp = {
  id: string
  auditId: string
  status: AuditFollowUpStatus
  scope: string
  responsible: Pick<User, 'id' | 'name' | 'isActive'>
  enabledBy: Pick<User, 'id' | 'name' | 'email'>
  enabledAt: string
  completedBy: Pick<User, 'id' | 'name' | 'email'> | null
  completedAt: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export type AuditReportStatus = 'DRAFT' | 'IN_REVIEW' | 'APPROVED'
export type AuditReportEditable = {
  executiveSummary: string
  conclusions: string
  recommendations: string
}
export type AuditReportSnapshot = {
  schemaVersion: 1
  generatedAt: string
  sourceFingerprint: string
  official: {
    identification: { code: string; title: string; auditType: string | null; process: { id: string; code: string | null; name: string } }
    objectives: string | null
    scope: string
    criteria: string
    dates: { plannedDate: string | null; plannedEndDate?: string | null; startDate: string | null }
    team: Array<{ id: string; auditorId: string; name: string; role: string; isActive: boolean; independenceStatus: string; independenceDeclaration: string | null; conflictDescription: string | null; mitigationMeasures: string | null }>
    processes: Array<{ id: string; code: string | null; name: string }>
    procedures: Array<{ id: string; code: string; name: string }>
     plan: { methodology: string | null; samplingMethod: string | null; resources: string | null; status: string | null; activities: Array<({ title: string } | { typeLabel: string; description: string | null }) & { id: string; type: string; status: string; scheduledStart: string; scheduledEnd: string; executionResult: string | null; executionObservations: string | null; process?: { id: string; code: string | null; name: string } | null; checklistItems?: Array<{ id: string; description: string; criteria: string; result: string; observations: string | null; required: boolean }> }> } | null
    checklists: Array<{ id: string; name: string; items: Array<{ id: string; description: string; criteria: string; result: string; observations: string | null; required: boolean }> }>
     results: { checklistTotal: number; checklistEvaluated: number; conform: number; nonConform: number; opportunity?: number; observation?: number; checklistNotApplicable?: number; checklistScored?: number; evaluationProgressPercent?: number; conformityPercent?: number; findingsTotal: number; findingsOpen: number; ticketTotal?: number; ticketsOpen?: number }
    findings: Array<{
      id: string
      title: string
      description: string
      type: string
      severity: string
      status: string
      dueDate: string | null
      responsible: { id: string; name: string; isActive: boolean } | null
      resolution: string | null
      checklistItem: { id: string; description: string } | null
      process: { id: string; code: string | null; name: string } | null
      procedure: { id: string; code: string; name: string } | null
      evidences: Array<{ id: string; name: string; description: string; url: string }>
      evidenceFiles: Array<{ id: string; filename: string; storageState: string; size: number }>
      actions: Array<{ id: string; title: string; description: string; objective: string | null; implementationPlan: string | null; responsible: { id: string; name: string; isActive: boolean } | null; priority: string; status: string; required: boolean; dueDate: string | null; completedAt: string | null; progressPercent: number; followUpId: string | null; followUpReason: string | null; followUpJustification: string | null; ticket?: { id: string; actionId: string; title: string; status: string; priority: string; dueDate: string | null; updatedAt: string } | null; progress: Array<{ note: string; percent: number | null; createdAt: string }> }>
      efficacyEvaluations: Array<{ id: string; status: string; outcome: string; responsible: { id: string; name: string; isActive: boolean } | null; scope: string; conclusion: string | null; recurrenceDetected: boolean; completedAt: string | null }>
    }>
    tickets?: Array<{ id: string; actionId: string; title: string; status: string; priority: string; dueDate: string | null; updatedAt: string }>
    evidences: Array<{ id: string; name: string; description: string; url: string }>
    evidenceFiles: Array<{ id: string; filename: string; storageState: string; size: number }>
  }
  editable: AuditReportEditable
}
export type AuditReportVersion = {
  id: string
  version: number
  snapshot: AuditReportSnapshot
  snapshotHash: string
  approvedBy: Pick<User, 'id' | 'name' | 'email'> | null
  approvedAt: string
  pdfEvidenceFile: { id: string; filename: string; storageState: string; size: number; createdAt: string } | null
}
export type AuditReport = {
  id: string
  auditId: string
  status: AuditReportStatus
  draftSnapshot: AuditReportSnapshot
  createdBy: Pick<User, 'id' | 'name' | 'email'> | null
  reviewedBy: Pick<User, 'id' | 'name' | 'email'> | null
  reviewedAt: string | null
  approvedVersionId: string | null
  versions: AuditReportVersion[]
  createdAt: string
  updatedAt: string
}

export type AuditProgramStatus = 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED'
export type AuditProgramProcessPriorityLevel = 'LOW' | 'MEDIUM' | 'HIGH'

export type AuditProgramAudit = {
  id: string
  code: string
  title: string
  status: AuditStatus
  plannedDate: string | null
  plannedEndDate: string | null
  startDate: string | null
  endDate: string | null
}

export type AuditProgram = {
  id: string
  companyId: string
  code: string
  name: string
  objective: string
  scope: string
  startDate: string
  endDate: string
  responsibleId: string | null
  responsible: Pick<User, 'id' | 'name' | 'isActive'> | null
  criteria: string
  resources: string | null
  risks: string | null
  notes: string | null
  status: AuditProgramStatus
  audits: AuditProgramAudit[]
  auditSummary: {
    total: number
    byStatus: Record<AuditStatus, number>
    terminal: number
    nonTerminal: number
  }
  createdAt: string
  updatedAt: string
}

export type AuditProgramProcessPriority = {
  id: string
  auditProgramId: string
  processId: string
  process: Pick<Process, 'id' | 'companyId' | 'code' | 'name' | 'type' | 'status'>
  criticality: number
  recentChanges: number
  previousUnfavorableResults: number
  score: number
  calculatedPriority: AuditProgramProcessPriorityLevel
  manualPriority: AuditProgramProcessPriorityLevel | null
  effectivePriority: AuditProgramProcessPriorityLevel
  manualJustification: string | null
  observations: string | null
  evaluatedBy: Pick<User, 'id' | 'name' | 'email'>
  createdAt: string
  updatedAt: string
}

export type AuditorType = 'INTERNAL' | 'EXTERNAL'
export type AuditorCompetencyDocument = {
  id: string
  competencyId: string
  filename: string
  mimeType: string
  size: number
  createdAt: string
}
export type AuditorStatus = 'AVAILABLE' | 'UNAVAILABLE' | 'INACTIVE'
export type AuditorCompetency = {
  id: string
  auditorId: string
  name: string
  level: number
  evidence: string | null
  documents?: AuditorCompetencyDocument[]
  createdAt: string
  updatedAt: string
}
export type Auditor = {
  id: string
  companyId: string
  name: string
  email: string
  phone: string | null
  type: AuditorType
  position: string | null
  organization: string | null
  experience: string | null
  status: AuditorStatus
  observations: string | null
  createdById: string | null
  createdBy: Pick<User, 'id' | 'name' | 'email' | 'isActive'> | null
  competencies: AuditorCompetency[]
  createdAt: string
  updatedAt: string
}

export type AuditTeamRole = 'LEAD' | 'MEMBER'
export type AuditIndependenceStatus = 'PENDING' | 'CLEAR' | 'CONFLICT' | 'MITIGATED'
export type AuditTeamPerson = Pick<User, 'id' | 'name' | 'email' | 'isActive'>
export type AuditTeamAuditor = Pick<Auditor, 'id' | 'companyId' | 'name' | 'email' | 'phone' | 'type' | 'position' | 'organization' | 'experience' | 'status' | 'observations'> & {
  competencies: AuditorCompetency[]
}
export type AuditTeamMember = {
  id: string
  auditId: string
  auditorId: string
  companyId: string
  role: AuditTeamRole
  assignedAt: string
  assignedBy: AuditTeamPerson | null
  observations: string | null
  isActive: boolean
  removedAt: string | null
  removedBy: AuditTeamPerson | null
  independenceStatus: AuditIndependenceStatus
  independenceDeclaration: string | null
  conflictDescription: string | null
  mitigationMeasures: string | null
  independenceEvaluatedAt: string | null
  independenceEvaluatedBy: AuditTeamPerson | null
  createdAt: string
  updatedAt: string
  auditor: AuditTeamAuditor
}
export type AuditTeamResponse = {
  members: AuditTeamMember[]
  history: AuditTeamMember[]
}

export type AuditPlanStatus = 'DRAFT' | 'READY' | 'APPROVED' | 'FINALIZADO' | 'CANCELLED'
export type AuditPlanApprovalStatus = 'PENDING' | 'APPROVED' | 'RETURNED' | 'CANCELLED'
export type AuditPlanActivityType = 'OPENING_MEETING' | 'DOCUMENT_REVIEW' | 'INTERVIEW' | 'PROCESS_REVIEW' | 'CLOSING_MEETING' | 'OTHER'
export type AuditPlanActivityStatus = 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
export type AuditPlanPerson = Pick<User, 'id' | 'name' | 'email' | 'isActive'>
export type AuditPlanProcess = Pick<Process, 'id' | 'name' | 'code' | 'companyId'>
export type AuditPlanActivityAuditor = {
  id: string
  teamMemberId: string
  auditorId: string
  name: string
  email: string
  role: AuditTeamRole
  type: AuditorType
  independenceStatus: AuditIndependenceStatus
  mitigationMeasures: string | null
}
export type AuditActivityExecutionResult = 'SATISFACTORY' | 'PARTIAL' | 'ISSUE' | 'NOT_APPLICABLE'
export type AuditPlanActivityExecution = {
  actualStart: string | null
  actualEnd: string | null
  result: AuditActivityExecutionResult | null
  observations: string | null
  startedBy: AuditPlanPerson | null
  completedBy: AuditPlanPerson | null
}
export type AuditPlanActivityChecklistItem = Pick<AuditChecklistItem, 'id' | 'checklistId' | 'description' | 'criteria' | 'result' | 'observations' | 'required' | 'position'>
export type AuditPlanActivityEvidence = Pick<AuditEvidence, 'id' | 'auditId' | 'findingId' | 'name' | 'description' | 'url'>
export type AuditPlanActivityEvidenceFile = Pick<AuditEvidenceFile, 'id' | 'auditId' | 'findingId' | 'actionId' | 'itemId' | 'filename' | 'mimeType' | 'size' | 'storageProvider' | 'storageState'>
export type AuditPlanActivityFinding = Pick<AuditFinding, 'id' | 'auditId' | 'title' | 'type' | 'severity' | 'status'>
export type AuditPlanActivityResources = {
  checklistItems: AuditPlanActivityChecklistItem[]
  evidences: AuditPlanActivityEvidence[]
  evidenceFiles: AuditPlanActivityEvidenceFile[]
  findings: AuditPlanActivityFinding[]
}
export type AuditPlanActivity = {
  id: string
  auditPlanId: string
  position: number
  type: AuditPlanActivityType
  description: string | null
  scheduledStart: string
  scheduledEnd: string
  location: string | null
  responsible: AuditPlanPerson | null
  process: AuditPlanProcess | null
  auditors: AuditPlanActivityAuditor[]
  execution?: AuditPlanActivityExecution
  resources?: AuditPlanActivityResources
  status: AuditPlanActivityStatus
  notes: string | null
  createdAt: string
  updatedAt: string
}
export type AuditPlanApprovalPerson = Pick<User, 'id' | 'name' | 'email' | 'role' | 'companyId' | 'isActive'>
export type AuditPlanApproval = {
  id: string
  status: AuditPlanApprovalStatus
  requestedAt: string
  requestComment: string | null
  decidedAt: string | null
  resolutionComment: string | null
  requestedBy: AuditPlanApprovalPerson
  approver: AuditPlanApprovalPerson
  decidedBy: AuditPlanApprovalPerson | null
}
export type AuditPlanCompletionSummary = {
  schemaVersion: 1
  activities: { total: number; completed: number; cancelled: number; pending: number }
  findings: { total: number; closed: number; pending: number }
  actions: { total: number; completed: number; cancelled: number; pending: number }
  tickets: { total: number; resolvedOrClosed: number; pending: number }
  efficacy: { required: number; satisfied: number; pending: number }
  pending: Array<{ key: string; count: number; label: string }>
}
export type AuditPlan = {
  id: string
  auditId: string
  methodology: string
  samplingMethod: string | null
  resources: string | null
  notes: string | null
  status: AuditPlanStatus
  preparedBy: AuditPlanPerson | null
  approvedBy: AuditPlanPerson | null
  approvedAt: string | null
  completedAt: string | null
  completionSummary: AuditPlanCompletionSummary | null
  completion: AuditPlanCompletionSummary | null
  approvalRequests: AuditPlanApproval[]
  activities: AuditPlanActivity[]
  createdAt: string
  updatedAt: string
}
export type AuditPlanResponse = { plan: AuditPlan | null }

// Historial append-only del ciclo de vida de una auditoría de calidad: solo lo escribe el backend.
export type AuditEvent = {
  id: string
  auditId: string
  eventType: AuditEventType
  summary: string
  actorId: string | null
  actor: Pick<User, 'id' | 'name' | 'isActive'> | null
  actorName: string | null
  actorEmail: string | null
  occurredAt: string
  changes: ProcessChangeItem[]
  metadata: Record<string, unknown> | null
}

export type ProcessSipocItem = {
  id: string
  processId: string
  description: string
  createdAt: string
  updatedAt: string
}

export type ProcessSipoc = {
  suppliers: ProcessSipocItem[]
  inputs: ProcessSipocItem[]
  processes: ProcessSipocItem[]
  outputs: ProcessSipocItem[]
  customers: ProcessSipocItem[]
}

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH'
export type RiskControlEvaluation = 'PENDING' | 'WEAK' | 'PARTIAL' | 'EFFECTIVE'
export type RiskType = 'ESTRATEGICO' | 'MISIONAL' | 'APOYO'
export type RiskAcceptanceStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED'
export type RiskTreatment = 'AVOID' | 'MITIGATE' | 'TRANSFER' | 'ACCEPT'
export type ProcessRiskControl = {
  id: string
  riskId: string
  description: string
  evaluation: RiskControlEvaluation
  createdAt: string
  updatedAt: string
}
export type ProcessRiskEvidence = {
  id: string
  riskId: string
  name: string
  description: string
  url: string
  createdAt: string
  updatedAt: string
}

// Estado del ciclo de aprobación colaborativa (flujo del dueño). Es independiente del veredicto
// formal acceptanceStatus: aquí se guarda quién pidió, quién decidió, cuándo y con qué comentario.
export type RiskApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'OUTDATED'
export type RiskApprovalSummary = {
  id: string
  status: RiskApprovalStatus
  requestedAt: string
  decidedBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  decidedAt: string | null
  comment: string | null
  ticketId: string | null
}
export type RiskApproval = {
  id: string
  riskId: string
  status: RiskApprovalStatus
  requestedBy: Pick<User, 'id' | 'name' | 'isActive'>
  requestedAt: string
  decidedBy: Pick<User, 'id' | 'name' | 'isActive'> | null
  decidedAt: string | null
  comment: string | null
  ticket: { id: string; title: string; status: TicketStatus } | null
  risk: {
    id: string
    code: string | null
    name: string
    description: string
    acceptanceStatus: RiskAcceptanceStatus
    treatment: RiskTreatment | null
    riskOwner: Pick<User, 'id' | 'name' | 'isActive'> | null
    inherentImpact: number
    inherentProbability: number
    inherentScore: number
    inherentLevel: RiskLevel
    residualImpact: number
    residualProbability: number
    residualScore: number
    residualLevel: RiskLevel
    controls: ProcessRiskControl[]
    process: { id: string; name: string; code: string | null }
  }
}
// Notificación in-app persistente: el link apunta a la sección que debe abrirse ("approvals/<id>").
export type AppNotification = {
  id: string
  title: string
  body: string
  link: string
  readAt: string | null
  createdAt: string
}
export type ProcessRisk = {
  id: string
  processId: string
  name: string
  description: string
  /**
   * Copia del tipo del proceso asociado, escrita solo por el backend. Es `string` (no RiskType)
   * porque los riesgos antiguos pueden conservar textos legados como «Operativo»; el formulario
   * no lo lee para pintar el campo, que muestra la categoría derivada del proceso.
   */
  riskType: string
  code: string | null
  riskOwner: Pick<User, 'id' | 'name' | 'isActive'> | null
  acceptanceStatus: RiskAcceptanceStatus
  treatment: RiskTreatment | null
  mitigationOwner: Pick<User, 'id' | 'name' | 'isActive'> | null
  mitigationDueDate: string | null
  inherentImpact: number
  inherentProbability: number
  inherentScore: number
  inherentLevel: RiskLevel
  residualImpact: number
  residualProbability: number
  residualScore: number
  residualLevel: RiskLevel
  controls: ProcessRiskControl[]
  evidences: ProcessRiskEvidence[]
  /** Último ciclo de aprobación del riesgo (null si nunca se envió a revisión). */
  approval: RiskApprovalSummary | null
  createdAt: string
  updatedAt: string
}


export type DashboardSummary = {
  totalCompanies: number
  totalDiagnostics: number
  draftDiagnostics: number
  inProgressDiagnostics: number
  completedDiagnostics: number
  pendingRecommendations: number
  activeActionPlans: number
  pendingActionItems: number
  overdueActionItems: number
}

export type DashboardRecentDiagnostic = Pick<Diagnostic, 'id' | 'title' | 'status' | 'updatedAt'> & { company: Pick<Company, 'id' | 'name'> }
export type DashboardPriorityRecommendation = Pick<Recommendation, 'id' | 'title' | 'priority' | 'status'> & { diagnostic: { id: string; title: string; company: { id: string; name: string } } }
export type DashboardUpcomingAction = Pick<ActionItem, 'id' | 'title' | 'status' | 'dueDate'> & { actionPlan: { id: string; title: string; diagnostic: { id: string; title: string; company: { id: string; name: string } } }; responsible: Pick<User, 'id' | 'name' | 'isActive'> | null }
export type DashboardRecentCompany = Pick<Company, 'id' | 'name' | 'industry' | 'updatedAt'> & { admin: Pick<User, 'id' | 'name' | 'isActive'> | null }

export type DashboardData = {
  summary: DashboardSummary
  recentDiagnostics: DashboardRecentDiagnostic[]
  priorityRecommendations: DashboardPriorityRecommendation[]
  upcomingActions: DashboardUpcomingAction[]
  recentCompanies: DashboardRecentCompany[]
}
